# Partilhado por backup.sh e restore-test.sh (não se executa sozinho). Contrato: context/features/staging-backups.md.
# Serve o staging e a produção. Sem variáveis C4G_BACKUP_* definidas, os valores são os do staging; a produção define-as
# num ficheiro carregado pela unidade systemd (deploy/production/backup/). Nenhuma destas variáveis é um segredo.
BACKUP_NAME="${C4G_BACKUP_NAME:-c4g-staging}"
ROOT="${C4G_BACKUP_ROOT:-/srv/c4g-staging}"
LOCK_DIR="${C4G_BACKUP_LOCK_DIR:-/var/lock}"
# Fontes: "contentor:utilizador" separados por espaço. Cada fonte é um PostgreSQL de onde se copiam as bases c4g_*.
read -r -a SOURCES <<< "${C4G_BACKUP_SOURCES:-c4g-staging-postgres-db-1:postgres}"
RESTORE_IMAGE="${C4G_BACKUP_RESTORE_IMAGE:-postgres:18}"
KEY_FILE="$ROOT/backup/backup.key"
WORK="$ROOT/backup/work"
R2_ENV="$ROOT/r2.env"
# Preenchidas por require_ready: todas as bases c4g_* de cada fonte (a Central, a entidade e as c4g_onb_* de entidades
# novas) e, para cada base, o contentor e o utilizador de onde se copia. Uma lista fixa deixaria de fora, em silêncio,
# a base de uma entidade nova.
DATABASES=()
declare -A DB_CONTAINER=() DB_USER=()
DATABASES_SQL="select datname from pg_database where not datistemplate and datallowconn and datname ~ '^c4g_[a-z0-9_]{1,50}\$' order by datname"
# Imagem com o cliente R2 (scripts/staging/r2Backup.js). C4G_BACKUP_IMAGE fixa-a (produção: o digest da aplicação).
# Sem ela usa-se a imagem da API mais recente construída nesta VPS; C4G_RELEASE força uma etiqueta.
if [ -n "${C4G_BACKUP_IMAGE:-}" ]; then
  IMAGE="$C4G_BACKUP_IMAGE"
elif [ "$BACKUP_NAME" != c4g-staging ]; then
  # Fora do staging a imagem nunca se adivinha: sem ela usar-se-ia a do staging, que vive na mesma máquina.
  echo "BACKUP_IMAGE_REQUIRED"; exit 1
else
  RELEASE="${C4G_RELEASE:-$(docker images c4g-staging-api --format '{{.Tag}}' 2>/dev/null | head -n 1)}"
  IMAGE="c4g-staging-api:$RELEASE"
fi

# Contagens registadas no manifesto no momento da cópia e repetidas no restauro (mesma consulta nos dois lados).
TABLES_SQL="select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p') and n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg_toast%'"
EVENTS_SQL="select count(*) from audit.event"

log() { printf '{"at":"%s","step":"%s"}\n' "$(date -u +%FT%TZ)" "$1"; }

# Cliente R2 dentro da imagem da API (a pasta de trabalho aparece em /b). Só imprime JSON sem segredos.
r2() { docker run --rm --user 0:0 --env-file "$R2_ENV" -v "$WORK":/b "$IMAGE" node scripts/staging/r2Backup.js "$@"; }

encrypt() { openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass "file:$KEY_FILE" -in "$1" -out "$2"; }
decrypt() { openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass "file:$KEY_FILE" -in "$1" -out "$2"; }

# psql e pg_dump na fonte de uma base: db_psql <base> <argumentos do psql>; db_dump <base>.
db_psql() { local db="$1"; shift; docker exec "${DB_CONTAINER[$db]}" psql -U "${DB_USER[$db]}" -d "$db" -v ON_ERROR_STOP=1 "$@"; }
db_dump() { docker exec "${DB_CONTAINER[$1]}" pg_dump -U "${DB_USER[$1]}" -Fc "$1"; }

# Eventos de auditoria de uma base; zero quando a base não tem audit.event (a do Keycloak).
# Uso: audit_events <comando psql com a base já escolhida>, que recebe ainda -Atc "<consulta>".
audit_events() {
  local present
  present=$("$@" -Atc "select to_regclass('audit.event') is not null") || return 1
  if [ "$present" = t ]; then "$@" -Atc "$EVENTS_SQL"; else echo 0; fi
}

require_ready() {
  [ -s "$KEY_FILE" ] || { echo "BACKUP_KEY_MISSING"; exit 1; }
  [ -s "$R2_ENV" ] || { echo "BACKUP_R2_ENV_MISSING"; exit 1; }
  [ "${#SOURCES[@]}" -gt 0 ] || { echo "BACKUP_SOURCE_INVALID"; exit 1; }
  local source
  for source in "${SOURCES[@]}"; do
    [[ "$source" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*:[a-z_][a-z0-9_]*$ ]] || { echo "BACKUP_SOURCE_INVALID"; exit 1; }
  done
  docker image inspect "$IMAGE" >/dev/null 2>&1 || { echo "BACKUP_IMAGE_MISSING $IMAGE"; exit 1; }
  install -d -m 700 "$WORK"
  local container user found db
  for source in "${SOURCES[@]}"; do
    container="${source%%:*}"; user="${source##*:}"
    found=$(docker exec "$container" psql -U "$user" -d postgres -v ON_ERROR_STOP=1 -Atc "$DATABASES_SQL") || { echo "BACKUP_DATABASE_LIST_FAILED $container"; exit 1; }
    while IFS= read -r db; do
      [ -n "$db" ] || continue
      [ -z "${DB_CONTAINER[$db]:-}" ] || { echo "BACKUP_DATABASE_DUPLICATE $db"; exit 1; }
      DB_CONTAINER[$db]="$container"; DB_USER[$db]="$user"; DATABASES+=("$db")
    done <<< "$found"
  done
  [ "${#DATABASES[@]}" -gt 0 ] || { echo "BACKUP_NO_DATABASES"; exit 1; }
  log "databases:${DATABASES[*]}"
}
