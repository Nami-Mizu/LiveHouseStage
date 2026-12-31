#!/usr/bin/env bash
# Create a timestamped backup archive under $LHS_DATA_DIR/backups.
# The archive contains:
#   db.sql             compressed pg_dump stream (not compressed inside)
#   config/env         copy of deploy/.env (contains secrets; archive is 600)
#   config/livekit.yaml  rendered LiveKit configuration
#   META               created-at / version metadata
# Assets are baked into the server image, so they are not copied here.
set -Eeuo pipefail
set +x
umask 077

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy/_common.sh
source "$SCRIPT_DIR/_common.sh"

case "${1:-}" in
  "") ;;
  -h|--help)
    cat <<'EOF'
Usage: sudo deploy/backup.sh

Backs up the PostgreSQL database and deployment configuration to
$LHS_DATA_DIR/backups/livehousestage-<UTC timestamp>.tar.gz. The archive is
created with mode 600 because config/env contains secrets. Redis is not backed
up (it holds cache/rate-limit state). The application must be running.
EOF
    exit 0
    ;;
  *) die "unknown argument: $1 (try --help)" ;;
esac

require_root
require_cmd openssl awk sed grep tar gzip docker
docker info >/dev/null 2>&1 || die "Docker daemon is not running"
docker compose version >/dev/null 2>&1 || die "the Docker Compose plugin is not available"
[[ -f "$ENV_FILE" ]] || die "$ENV_FILE not found; run deploy/bootstrap.sh first"

data_dir="$(env_get LHS_DATA_DIR)"
[[ -n "$data_dir" && "$data_dir" == /* && "$data_dir" != "/" ]] || die "LHS_DATA_DIR is missing or invalid in $ENV_FILE"
data_dir="$(realpath -m -- "$data_dir")"
backups_dir="$data_dir/backups"
version="$(env_get LHS_VERSION)"
[[ -n "$version" ]] || version="unknown"
install -d -m 700 -- "$backups_dir"

if [[ -z "$(compose ps -q postgres 2>/dev/null || true)" ]]; then
  die "the Postgres container is not running; start the stack before taking a backup"
fi
wait_for_service_health postgres 30 || die "Postgres is not healthy; refusing to take an inconsistent backup"

stage="$(mktemp -d "${backups_dir}/.backup.XXXXXX")"
cleanup() {
  rm -rf -- "$stage"
}
trap cleanup EXIT

log "dumping PostgreSQL (streaming into the staging directory; no secrets are printed)"
if ! compose exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' > "$stage/db.sql"; then
  die "pg_dump failed; no backup was published"
fi
[[ -s "$stage/db.sql" ]] || die "pg_dump produced an empty file; no backup was published"
# A quick sanity check that this is a PostgreSQL dump, not an error message.
grep -q 'PostgreSQL database dump' "$stage/db.sql" || die "the database dump does not look like pg_dump output; no backup was published"

install -d -m 700 -- "$stage/config"
cp -p -- "$ENV_FILE" "$stage/config/env"
chmod 600 -- "$stage/config/env"
if [[ -f "$data_dir/livekit/livekit.yaml" ]]; then
  cp -p -- "$data_dir/livekit/livekit.yaml" "$stage/config/livekit.yaml"
  chmod 600 -- "$stage/config/livekit.yaml"
else
  warn "rendered LiveKit configuration is missing; continuing without it"
fi

{
  printf 'format=livehousestage-backup-1\n'
  printf 'created_at=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  printf 'version=%s\n' "$version"
} > "$stage/META"
chmod 600 -- "$stage/META"

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
archive="$backups_dir/livehousestage-${timestamp}.tar.gz"
if [[ -e "$archive" ]]; then
  archive="$backups_dir/livehousestage-${timestamp}-$$.tar.gz"
fi

log "writing $archive"
tar -czf "$archive" -C "$stage" .
chmod 600 -- "$archive"

printf '%s\n' "$archive"
log "backup complete: $(du -h -- "$archive" | awk '{print $1}')"
