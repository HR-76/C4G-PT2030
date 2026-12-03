#!/usr/bin/env bash
# Cópia diária das bases para o R2 (staging: pasta backups/staging/). Corre como root, via systemd.
# O ambiente vem das variáveis C4G_BACKUP_* (ver common.sh); sem elas é o staging.
# Contrato: context/features/staging-backups.md · Operação: context/runbooks/staging-backups.md
set -euo pipefail
umask 077
source "$(dirname "$0")/common.sh"

exec 9>"$LOCK_DIR/$BACKUP_NAME-backup.lock"
flock -n 9 || { echo "BACKUP_ALREADY_RUNNING"; exit 0; }

require_ready
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
trap 'rm -rf "$WORK"/*' EXIT

for db in "${DATABASES[@]}"; do
  log "dump:$db"
  # Manifesto: contagens e papéis (só nomes) no momento da cópia, para o teste de restauro.
  events=$(audit_events db_psql "$db")
  [[ "$events" =~ ^[0-9]+$ ]] || { echo "BACKUP_MANIFEST_FAILED $db"; exit 1; }
  db_psql "$db" -Atc "select json_build_object('database',current_database(),'serverVersion',current_setting('server_version_num'),'auditEvents',$events::bigint,'tables',($TABLES_SQL),'roles',(select coalesce(json_agg(rolname order by rolname),'[]'::json) from pg_roles where rolname like 'c4g\_%'))" > "$WORK/$db.json"
  db_dump "$db" > "$WORK/$db.dump"
  [ -s "$WORK/$db.dump" ] || { echo "BACKUP_DUMP_EMPTY $db"; exit 1; }
  encrypt "$WORK/$db.dump" "$WORK/$db.dump.enc"
  rm -f "$WORK/$db.dump"
  log "upload:$db"
  r2 put "/b/$db.dump.enc" --database "$db" --stamp "$STAMP"
  r2 put "/b/$db.json" --database "$db" --stamp "$STAMP" --kind manifest
  rm -f "$WORK/$db.dump.enc" "$WORK/$db.json"
done

log "prune"
args=(); for db in "${DATABASES[@]}"; do args+=(--database "$db"); done
r2 prune "${args[@]}" --apply
log "status"
r2 status "${args[@]}"
