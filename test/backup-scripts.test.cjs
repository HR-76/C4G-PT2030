'use strict';
// Simulated runs of the shared backup scripts (deploy/staging/backup) with fake docker, openssl and flock.
// Contract: context/features/production-package-december-update.md (fase C). Nothing here touches Docker, PostgreSQL or R2.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),scripts=path.join(root,'deploy/staging/backup'),production=path.join(root,'deploy/production/backup');
// The plain binary, not Git's bin\bash.exe wrapper: the wrapper puts its own tools ahead of the simulated ones in PATH.
const gitBash='C:\\Program Files\\Git\\usr\\bin\\bash.exe';
const bash=process.platform==='win32'?(fs.existsSync(gitBash)?gitBash:null):'bash';
const posix=value=>process.platform==='win32'?value.replace(/\\/g,'/').replace(/^([A-Za-z]):/,(_,drive)=>`/${drive.toLowerCase()}`):value;

const FAKE_DOCKER=`#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$FAKE_LOG"
case "$1" in
  image) exit 0;;
  images) echo fake-tag; exit 0;;
  run) echo '{"ok":true}'; exit 0;;
  exec)
    container="$2"; tool="$3"; sql="\${@: -1}"
    if [ "$tool" = pg_dump ]; then echo DUMP; exit 0; fi
    case "$sql" in
      *pg_database*) if [ "$container" = "\${FAKE_SECOND:-none}" ]; then printf '%s\\n' \${FAKE_SECOND_DATABASES:-c4g_keycloak}; else printf 'c4g_central\\nc4g_tenant\\n'; fi;;
      *to_regclass*) if [ "$container" = "\${FAKE_SECOND:-none}" ]; then echo f; else echo t; fi;;
      *json_build_object*) echo '{}';;
      *"from audit.event"*) echo 7;;
    esac
    exit 0;;
esac
exit 0
`;
const FAKE_OPENSSL=`#!/usr/bin/env bash
while [ $# -gt 0 ]; do case "$1" in -in) in="$2"; shift;; -out) out="$2"; shift;; esac; shift; done
cp "$in" "$out"
`;

function sandbox(){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'c4g-backup-test-')),bin=path.join(directory,'bin'),area=path.join(directory,'root');
 for(const folder of [bin,path.join(area,'backup'),path.join(directory,'lock')])fs.mkdirSync(folder,{recursive:true});
 for(const [name,body] of [['docker',FAKE_DOCKER],['openssl',FAKE_OPENSSL],['flock','#!/usr/bin/env bash\nexit 0\n'],
  // install -m fails on Windows file systems; the real one runs on the server.
  ['install','#!/usr/bin/env bash\nmkdir -p "${@: -1}"\n']])fs.writeFileSync(path.join(bin,name),body,{mode:0o755});
 fs.writeFileSync(path.join(area,'backup/backup.key'),'synthetic');fs.writeFileSync(path.join(area,'r2.env'),'SYNTHETIC=1\n');
 return {directory,bin,area,log:path.join(directory,'docker.log'),lock:path.join(directory,'lock')};
}
function run(script,box,extra={}){
 const env={...process.env,PATH:`${posix(box.bin)}:/usr/bin:/bin`,FAKE_LOG:posix(box.log),C4G_BACKUP_LOCK_DIR:posix(box.lock),...extra};
 for(const name of Object.keys(env))if(name.startsWith('C4G_BACKUP_')&&!(name in extra)&&name!=='C4G_BACKUP_LOCK_DIR')delete env[name];
 delete env.C4G_RELEASE;
 const result=spawnSync(bash,[posix(path.join(scripts,script))],{env,encoding:'utf8'});
 const calls=fs.existsSync(box.log)?fs.readFileSync(box.log,'utf8').split('\n').filter(Boolean):[];
 return {...result,calls};
}
const skip=bash?false:'bash not available';

test('without configuration the scripts keep the staging defaults',()=>{
 const common=fs.readFileSync(path.join(scripts,'common.sh'),'utf8');
 for(const expected of ['${C4G_BACKUP_NAME:-c4g-staging}','${C4G_BACKUP_ROOT:-/srv/c4g-staging}','${C4G_BACKUP_SOURCES:-c4g-staging-postgres-db-1:postgres}','${C4G_BACKUP_RESTORE_IMAGE:-postgres:18}','${C4G_BACKUP_LOCK_DIR:-/var/lock}'])assert.ok(common.includes(expected),expected);
 assert.match(common,/docker images c4g-staging-api /);
 assert.match(common,/IMAGE="c4g-staging-api:\$RELEASE"/);
 assert.match(fs.readFileSync(path.join(scripts,'backup.sh'),'utf8'),/\$LOCK_DIR\/\$BACKUP_NAME-backup\.lock/);
 // The deployed staging units call the scripts by these paths and set no variables.
 for(const unit of ['c4g-staging-backup.service','c4g-staging-restore-test.service']){
  const text=fs.readFileSync(path.join(scripts,unit),'utf8');
  assert.match(text,/ExecStart=\/bin\/bash \/srv\/c4g-staging\/src\/deploy\/staging\/backup\//);assert.doesNotMatch(text,/Environment/);
 }
});

test('staging-shaped run: one source, the same commands as before',{skip},()=>{
 const box=sandbox();
 const result=run('backup.sh',box,{C4G_BACKUP_ROOT:posix(box.area)});
 assert.equal(result.status,0,result.stdout+result.stderr);
 const exec=result.calls.filter(call=>call.startsWith('exec '));
 assert.ok(exec.every(call=>call.startsWith('exec c4g-staging-postgres-db-1 ')));
 assert.ok(result.calls.includes('exec c4g-staging-postgres-db-1 pg_dump -U postgres -Fc c4g_central'));
 assert.ok(result.calls.includes('exec c4g-staging-postgres-db-1 pg_dump -U postgres -Fc c4g_tenant'));
 const uploads=result.calls.filter(call=>call.startsWith('run ')&&call.includes(' put '));
 assert.equal(uploads.length,4);
 assert.ok(uploads.every(call=>call.includes('c4g-staging-api:fake-tag node scripts/staging/r2Backup.js put ')));
 assert.ok(result.calls.some(call=>/ prune --database c4g_central --database c4g_tenant --apply$/.test(call)));
 assert.ok(fs.existsSync(path.join(box.lock,'c4g-staging-backup.lock')));
 assert.deepEqual(fs.readdirSync(path.join(box.area,'backup/work')),[]);
});

test('production-shaped run: two sources, each database from its own container and user',{skip},()=>{
 const box=sandbox();
 const conf=Object.fromEntries(fs.readFileSync(path.join(production,'backup.conf.example'),'utf8').split(/\r?\n/).filter(line=>line&&!line.startsWith('#')).map(line=>{const at=line.indexOf('=');return [line.slice(0,at),line.slice(at+1)];}));
 assert.deepEqual(Object.keys(conf).sort(),['C4G_BACKUP_IMAGE','C4G_BACKUP_NAME','C4G_BACKUP_RESTORE_IMAGE','C4G_BACKUP_ROOT','C4G_BACKUP_SOURCES']);
 assert.equal(conf.C4G_BACKUP_ROOT,'/srv/c4g-production');assert.equal(conf.C4G_BACKUP_IMAGE,'');
 const sources=conf.C4G_BACKUP_SOURCES.split(' ');
 assert.deepEqual(sources,['c4g-production-postgres-db-1:postgres','c4g-production-keycloak-keycloak-db-1:c4g_keycloak']);
 const result=run('backup.sh',box,{...conf,C4G_BACKUP_ROOT:posix(box.area),C4G_BACKUP_IMAGE:'registry.invalid/c4g@sha256:'+'a'.repeat(64),FAKE_SECOND:'c4g-production-keycloak-keycloak-db-1'});
 assert.equal(result.status,0,result.stdout+result.stderr);
 assert.ok(result.calls.includes('exec c4g-production-postgres-db-1 pg_dump -U postgres -Fc c4g_central'));
 assert.ok(result.calls.includes('exec c4g-production-keycloak-keycloak-db-1 pg_dump -U c4g_keycloak -Fc c4g_keycloak'));
 // The Keycloak database has no audit schema: it is never counted there.
 assert.ok(!result.calls.some(call=>call.startsWith('exec c4g-production-keycloak-keycloak-db-1 ')&&call.includes('from audit.event')));
 assert.ok(result.calls.some(call=>/ prune --database c4g_central --database c4g_tenant --database c4g_keycloak --apply$/.test(call)));
 assert.ok(result.calls.filter(call=>call.startsWith('run ')).every(call=>call.includes('registry.invalid/c4g@sha256:')));
 assert.ok(!result.calls.some(call=>call.startsWith('images ')),'a configured image is never guessed from local tags');
 assert.doesNotMatch(result.calls.join('\n')+result.stdout,/c4g-staging/);
 assert.ok(fs.existsSync(path.join(box.lock,'c4g-production-backup.lock')));
});

test('a database name present in two sources and a malformed source are refused before any copy',{skip},()=>{
 let box=sandbox();
 let result=run('backup.sh',box,{C4G_BACKUP_ROOT:posix(box.area),C4G_BACKUP_SOURCES:'first:postgres second:postgres',FAKE_SECOND:'second',FAKE_SECOND_DATABASES:'c4g_central'});
 assert.equal(result.status,1);assert.match(result.stdout,/BACKUP_DATABASE_DUPLICATE c4g_central/);
 assert.ok(!result.calls.some(call=>call.includes('pg_dump')));
 // Outside staging the client image is never guessed from the staging tags on the same machine.
 box=sandbox();
 result=run('backup.sh',box,{C4G_BACKUP_ROOT:posix(box.area),C4G_BACKUP_NAME:'c4g-production',C4G_BACKUP_IMAGE:''});
 assert.equal(result.status,1);assert.match(result.stdout,/BACKUP_IMAGE_REQUIRED/);assert.equal(result.calls.length,0);
 box=sandbox();
 result=run('backup.sh',box,{C4G_BACKUP_ROOT:posix(box.area),C4G_BACKUP_SOURCES:'only-a-container'});
 assert.equal(result.status,1);assert.match(result.stdout,/BACKUP_SOURCE_INVALID/);
 assert.equal(result.calls.filter(call=>call.startsWith('exec ')).length,0);
});

test('production units load the configuration file and never point at staging',()=>{
 for(const name of ['c4g-production-backup.service','c4g-production-restore-test.service']){
  const unit=fs.readFileSync(path.join(production,name),'utf8');
  assert.match(unit,/^EnvironmentFile=\/srv\/c4g-production\/backup\/backup\.conf$/m);
  assert.match(unit,/^ExecStart=\/bin\/bash \/srv\/c4g-production\/backup\/bin\/(backup|restore-test)\.sh$/m);
 }
 for(const name of fs.readdirSync(production))assert.doesNotMatch(fs.readFileSync(path.join(production,name),'utf8'),/c4g-staging|\/srv\/c4g-staging|backups\/staging/,name);
 assert.match(fs.readFileSync(path.join(production,'c4g-production-backup.timer'),'utf8'),/^OnCalendar=\*-\*-\* \d\d:\d\d:00 UTC$/m);
 assert.match(fs.readFileSync(path.join(production,'README.md'),'utf8'),/backups\/production\//);
});
