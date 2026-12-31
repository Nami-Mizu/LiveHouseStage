#!/usr/bin/env bash
# Upgrade (or roll back) an existing LiveHouseStage deployment.
# Takes a backup, switches the image tag, pulls/builds, recreates containers,
# waits for health, and rolls back to the previous tag if the new one fails.
set -Eeuo pipefail
set +x

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy/_common.sh
source "$SCRIPT_DIR/_common.sh"

VERSION_ARG=""
MODE_ARG=""
DOMAIN_ARG=""
EMAIL_ARG=""
DATA_DIR_ARG=""
ROLLBACK=0
SKIP_PULL=0
SKIP_BACKUP=0
NON_INTERACTIVE=0
DRY_RUN=0

usage() {
  cat <<'EOF'
Usage: sudo deploy/update.sh [options]

  --version TAG        image tag to deploy (registry tag / local image tag)
  --rollback           deploy the version recorded from the last update
  --mode public|local  change deployment mode (delegates to bootstrap.sh)
  --domain NAME        change the domain (delegates to bootstrap.sh)
  --email ADDRESS      change the ACME contact email (delegates to bootstrap.sh)
  --data-dir PATH      must match the existing deployment
  --skip-pull          build without --pull, or skip registry pulls
  --skip-backup        do not take a pre-update backup (not recommended)
  --non-interactive    never prompt (forwarded to bootstrap.sh)
  --dry-run            print the plan only
  -h, --help           show this help

A backup is taken before every real update. Config changes are handled by
bootstrap.sh after the backup. --rollback and --version are mutually exclusive.
EOF
}

while (( $# > 0 )); do
  case "$1" in
    --version) [[ $# -ge 2 ]] || die "--version needs a value"; VERSION_ARG="$2"; shift 2 ;;
    --version=*) VERSION_ARG="${1#*=}"; shift ;;
    --mode) [[ $# -ge 2 ]] || die "--mode needs a value"; MODE_ARG="$2"; shift 2 ;;
    --mode=*) MODE_ARG="${1#*=}"; shift ;;
    --domain) [[ $# -ge 2 ]] || die "--domain needs a value"; DOMAIN_ARG="$2"; shift 2 ;;
    --domain=*) DOMAIN_ARG="${1#*=}"; shift ;;
    --email) [[ $# -ge 2 ]] || die "--email needs a value"; EMAIL_ARG="$2"; shift 2 ;;
    --email=*) EMAIL_ARG="${1#*=}"; shift ;;
    --data-dir) [[ $# -ge 2 ]] || die "--data-dir needs a value"; DATA_DIR_ARG="$2"; shift 2 ;;
    --data-dir=*) DATA_DIR_ARG="${1#*=}"; shift ;;
    --rollback) ROLLBACK=1; shift ;;
    --skip-pull) SKIP_PULL=1; shift ;;
    --skip-backup) SKIP_BACKUP=1; shift ;;
    --non-interactive) NON_INTERACTIVE=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown argument: $1 (try --help)" ;;
  esac
done
export DRY_RUN

[[ -f "$ENV_FILE" ]] || die "$ENV_FILE not found; run deploy/bootstrap.sh first"
if (( ROLLBACK )) && [[ -n "$VERSION_ARG" ]]; then
  die "--rollback and --version cannot be used together"
fi

existing_mode="$(env_get LHS_MODE)"
existing_domain="$(env_get LHS_DOMAIN | tr '[:upper:]' '[:lower:]')"
existing_email="$(env_get LHS_ACME_EMAIL)"
existing_data_dir="$(env_get LHS_DATA_DIR)"
current_version="$(env_get LHS_VERSION)"
image_source="$(env_get LHS_IMAGE_SOURCE)"; [[ -n "$image_source" ]] || image_source="build"
[[ -n "$existing_data_dir" ]] || die "LHS_DATA_DIR is missing from $ENV_FILE"

if [[ -n "$DATA_DIR_ARG" ]]; then
  requested_data_dir="$(realpath -m -- "$DATA_DIR_ARG")"
  [[ "$requested_data_dir" == "$(realpath -m -- "$existing_data_dir")" ]] \
    || die "changing the data directory is not an update operation; run deploy/bootstrap.sh for that"
fi
data_dir="$existing_data_dir"
[[ "$data_dir" == /* && "$data_dir" != "/" ]] || die "LHS_DATA_DIR in $ENV_FILE must be absolute and not /"
state_dir="$data_dir/state"
previous_version_file="$state_dir/previous-version"

# ---------------------------------------------------------------------------
# Configuration changes are applied by bootstrap.sh (after our backup).
# ---------------------------------------------------------------------------
config_change=0
if [[ -n "$MODE_ARG" && "$MODE_ARG" != "$existing_mode" ]]; then config_change=1; fi
if [[ -n "$DOMAIN_ARG" && "${DOMAIN_ARG,,}" != "$existing_domain" ]]; then config_change=1; fi
if [[ -n "$EMAIL_ARG" && "$EMAIL_ARG" != "$existing_email" ]]; then config_change=1; fi

if (( config_change )); then
  (( ROLLBACK )) && die "--rollback cannot be combined with mode/domain/email changes"
  if (( ! DRY_RUN && ! SKIP_BACKUP )); then
    log "taking a backup before changing configuration"
    "$SCRIPT_DIR/backup.sh" || die "backup failed; configuration was not changed"
  fi
  bootstrap_args=()
  [[ -n "$MODE_ARG" ]] && bootstrap_args+=(--mode "$MODE_ARG")
  [[ -n "$DOMAIN_ARG" ]] && bootstrap_args+=(--domain "$DOMAIN_ARG")
  [[ -n "$EMAIL_ARG" ]] && bootstrap_args+=(--email "$EMAIL_ARG")
  [[ -n "$VERSION_ARG" ]] && bootstrap_args+=(--version "$VERSION_ARG")
  bootstrap_args+=(--data-dir "$data_dir")
  (( SKIP_PULL )) && bootstrap_args+=(--skip-pull)
  (( NON_INTERACTIVE )) && bootstrap_args+=(--non-interactive)
  (( DRY_RUN )) && bootstrap_args+=(--dry-run)
  log "applying configuration change through bootstrap.sh"
  exec "$SCRIPT_DIR/bootstrap.sh" "${bootstrap_args[@]}"
fi

# ---------------------------------------------------------------------------
# Normal version update / rollback
# ---------------------------------------------------------------------------
target_version="$VERSION_ARG"
if (( ROLLBACK )); then
  [[ -s "$previous_version_file" ]] \
    || die "no previous version is recorded in $previous_version_file; use --version instead"
  target_version="$(tr -d '[:space:]' < "$previous_version_file")"
fi
[[ -n "$target_version" ]] || die "specify --version TAG (or --rollback)"
[[ "$target_version" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || die "invalid version tag: $target_version"
if [[ "$image_source" == "registry" ]]; then
  [[ "$target_version" != "local" && "$target_version" != "latest" ]] \
    || die "registry mode needs a release tag, not '$target_version'"
fi
[[ -n "$current_version" ]] || die "LHS_VERSION is missing from $ENV_FILE"

if [[ "$target_version" == "$current_version" ]] && (( ! ROLLBACK )); then
  log "already running version $current_version; nothing to do"
  exit 0
fi

if (( DRY_RUN )); then
  cat <<EOF
[dry-run] LiveHouseStage update plan
  current version:  $current_version
  target version:   $target_version
  rollback:         $ROLLBACK
  image source:     $image_source
  data dir:         $data_dir
  pre-update backup: $( (( SKIP_BACKUP )) && printf 'skipped' || printf 'yes' )
  pull/build:       $( [[ "$image_source" == registry ]] && printf 'pull' || printf 'build' )$( (( SKIP_PULL )) && printf ' (without --pull)' || true )
No files, backups or containers were changed.
EOF
  exit 0
fi

require_root
require_cmd openssl awk sed grep docker tar gzip
docker info >/dev/null 2>&1 || die "Docker daemon is not running"
docker compose version >/dev/null 2>&1 || die "the Docker Compose plugin is not available"

if (( SKIP_BACKUP )); then
  warn "skipping the pre-update backup (--skip-backup)"
else
  log "taking a pre-update backup"
  "$SCRIPT_DIR/backup.sh" || die "backup failed; update aborted before changing images"
fi

server_image="$(env_get LHS_SERVER_IMAGE)"
web_image="$(env_get LHS_WEB_IMAGE)"
if [[ -z "$server_image" || -z "$web_image" ]]; then
  if [[ "$image_source" == "registry" ]]; then
    server_image="${server_image:-ghcr.io/nami-mizu/livehousestage-server}"
    web_image="${web_image:-ghcr.io/nami-mizu/livehousestage-web}"
  else
    server_image="${server_image:-livehousestage-server}"
    web_image="${web_image:-livehousestage-web}"
  fi
fi

rollback_update() {
  warn "update to $target_version failed; rolling back the image tag to $previous_version"
  env_set LHS_VERSION "$previous_version"
  if [[ "$image_source" == "registry" ]]; then
    if ! run compose pull server web; then
      warn "could not pull the previous images; rollback may fail if they are not cached"
    fi
  else
    local image
    for image in "${server_image}:${previous_version}" "${web_image}:${previous_version}"; do
      if ! docker image inspect "$image" >/dev/null 2>&1; then
        warn "previous image $image is not present locally; rollback may fail"
      fi
    done
  fi
  if ! run compose up -d --remove-orphans; then
    die "rollback failed: docker compose up did not succeed. Inspect the stack before retrying."
  fi
  if ! wait_for_stack postgres redis server web; then
    show_failed_health
    die "rollback containers started but did not become healthy. Database migrations from the failed version may already have run."
  fi
  die "update to $target_version failed and was rolled back to $previous_version. Database migrations from the failed version (if any) are not reverted."
}

previous_version="$current_version"
log "switching $ENV_FILE to version $target_version (not printed: any secrets)"
env_set LHS_VERSION "$target_version"

log "acquiring images"
if ! acquire_images "$image_source" "$SKIP_PULL"; then
  env_set LHS_VERSION "$previous_version"
  die "failed to acquire images for $target_version; the running containers were not changed"
fi

log "recreating the stack"
if ! run compose up -d --remove-orphans; then
  rollback_update
fi
if ! wait_for_stack postgres redis server web; then
  show_failed_health
  rollback_update
fi

# Record the successful transition for a future --rollback.
install -d -m 700 -- "$state_dir"
tmp="$(mktemp "${state_dir}/previous-version.XXXXXX")"
printf '%s\n' "$previous_version" > "$tmp"
chmod 600 -- "$tmp"
mv -f -- "$tmp" "$previous_version_file"
chmod 600 -- "$previous_version_file"

cat <<EOF
LiveHouseStage updated: $previous_version -> $target_version

To roll back one step:
  sudo deploy/update.sh --rollback
EOF
