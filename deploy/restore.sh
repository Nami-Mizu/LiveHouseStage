#!/usr/bin/env bash
# Restore a database backup created by deploy/backup.sh into the running
# deployment. The current database is dumped to a safety backup first, the API
# server is stopped while pg_restore/psql runs in a single transaction, and the
# server is then restarted and health-checked.
#
# Configuration in the archive (config/env, config/livekit.yaml) is NOT applied
# automatically: restoring .env over an existing Postgres volume can change the
# database password the cluster was initialized with. Those files are kept in
# the archive for manual recovery. Database and configuration need to match.
set -Eeuo pipefail
set +x
umask 077

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy/_common.sh
source "$SCRIPT_DIR/_common.sh"

ASSUME_YES=0
ARCHIVE=""

usage() {
  cat <<'EOF'
Usage: sudo deploy/restore.sh [--yes] [BACKUP.tar.gz]

Restores the PostgreSQL database from a backup produced by deploy/backup.sh.
Without BACKUP, the newest archive in $LHS_DATA_DIR/backups is used.

  --yes       do not ask for confirmation
  -h, --help  show this help

Only the database is restored. config/env and config/livekit.yaml inside the
archive are not applied automatically (see deploy/README.md). Stop clients
before restoring; the API server is stopped for the duration.
EOF
}

while (( $# > 0 )); do
  case "$1" in
    --yes|-y) ASSUME_YES=1; shift ;;
    -h|--help) usage; exit 0 ;;
    --*) die "unknown argument: $1 (try --help)" ;;
    *)
      [[ -z "$ARCHIVE" ]] || die "only one backup archive may be given"
      ARCHIVE="$1"
      shift
      ;;
  esac
done

require_root
require_cmd openssl awk sed grep tar gzip docker curl
docker info >/dev/null 2>&1 || die "Docker daemon is not running"
docker compose version >/dev/null 2>&1 || die "the Docker Compose plugin is not available"
[[ -f "$ENV_FILE" ]] || die "$ENV_FILE not found; run deploy/bootstrap.sh first"

data_dir="$(env_get LHS_DATA_DIR)"
[[ -n "$data_dir" && "$data_dir" == /* && "$data_dir" != "/" ]] || die "LHS_DATA_DIR is missing or invalid in $ENV_FILE"
data_dir="$(realpath -m -- "$data_dir")"
backups_dir="$data_dir/backups"

if [[ -z "$ARCHIVE" ]]; then
  ARCHIVE="$(ls -1t "$backups_dir"/livehousestage-*.tar.gz 2>/dev/null | head -n1 || true)"
  [[ -n "$ARCHIVE" ]] || die "no backup found in $backups_dir; pass an archive path explicitly"
fi
[[ -f "$ARCHIVE" ]] || die "backup archive not found: $ARCHIVE"

if [[ -z "$(compose ps -q postgres 2>/dev/null || true)" ]]; then
  die "the Postgres container is not running; start the stack before restoring"
fi
wait_for_service_health postgres 30 || die "Postgres is not healthy"

# Reject archives with path traversal or absolute paths before extracting.
if tar -tzf "$ARCHIVE" | grep -Eq '(^/|(^|/)\.\.(/|$))'; then
  die "refusing to extract backup with absolute or '..' paths"
fi

tmp="$(mktemp -d)"
cleanup() {
  rm -rf -- "$tmp"
}
trap cleanup EXIT

log "extracting and validating $ARCHIVE"
tar -xzf "$ARCHIVE" -C "$tmp" --no-same-owner --no-same-permissions
[[ -s "$tmp/db.sql" ]] || die "backup does not contain db.sql"
grep -q 'PostgreSQL database dump' "$tmp/db.sql" || die "backup db.sql is not a PostgreSQL dump"

if (( ! ASSUME_YES )); then
  if [[ ! -t 0 ]]; then
    die "no terminal available; pass --yes to confirm the restore"
  fi
  printf 'This replaces the current database with %s. Continue? [y/N] ' "$ARCHIVE" >&2
  read -r answer || answer=""
  [[ "${answer,,}" == "y" || "${answer,,}" == "yes" ]] || die "restore cancelled"
fi

log "taking a safety backup of the current database first"
safety_backup="$("$SCRIPT_DIR/backup.sh" | tail -n1)" || die "could not create a safety backup; restore aborted"
log "safety backup: $safety_backup"

server_stopped=0
stop_server() {
  if [[ -n "$(compose ps -q server 2>/dev/null || true)" ]]; then
    log "stopping the API server"
    compose stop server
    server_stopped=1
  fi
}

log "restoring the database (single transaction)"
stop_server
restore_ok=0
if compose exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -v ON_ERROR_STOP=1 --single-transaction -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$tmp/db.sql"; then
  restore_ok=1
fi

if (( server_stopped )); then
  log "restarting the API server"
  if ! compose start server; then
    warn "the database was restored, but the API server failed to start; start it manually and check the logs"
  fi
fi

if (( ! restore_ok )); then
  die "database restore failed and was rolled back by psql's single transaction; inspect the error above"
fi

if (( server_stopped )); then
  if ! wait_for_stack server web; then
    show_failed_health
    die "the database was restored, but the API server did not become healthy; inspect the logs"
  fi
fi

log "database restore completed. The pre-restore state was saved at: $safety_backup"
log "Configuration files in the archive (config/env, config/livekit.yaml) were not applied automatically."
