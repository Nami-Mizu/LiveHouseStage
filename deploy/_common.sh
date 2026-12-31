#!/usr/bin/env bash
# Shared helpers for the deploy scripts. Source this file; do not execute it.
# This file never prints secret values.

COMMON_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$COMMON_DIR"
REPO_ROOT="$(cd -- "$DEPLOY_DIR/.." && pwd)"
COMPOSE_FILE="$DEPLOY_DIR/docker-compose.yml"
ENV_FILE="$DEPLOY_DIR/.env"

DRY_RUN="${DRY_RUN:-0}"

die() {
  printf '[error] %s\n' "$*" >&2
  exit 1
}

warn() {
  printf '[warn] %s\n' "$*" >&2
}

log() {
  printf '[deploy] %s\n' "$*" >&2
}

require_root() {
  [[ "$(id -u)" -eq 0 ]] || die "run this script as root (for example: sudo $0 ...)"
}

require_cmd() {
  local command_name
  for command_name in "$@"; do
    command -v "$command_name" >/dev/null 2>&1 || die "required command not found: $command_name"
  done
}

run() {
  if (( DRY_RUN )); then
    printf '[dry-run]'
    printf ' %q' "$@"
    printf '\n'
  else
    "$@"
  fi
}

compose() {
  docker compose \
    --project-name "${COMPOSE_PROJECT_NAME:-livehousestage}" \
    --project-directory "$DEPLOY_DIR" \
    --env-file "$ENV_FILE" \
    -f "$COMPOSE_FILE" \
    "$@"
}

# Read one variable from an env-format file. Returns empty if absent.
# Supports unquoted, single-quoted and simple double-quoted values.
env_get() {
  local key="$1" file="${2:-$ENV_FILE}"
  [[ -f "$file" ]] || return 0
  LHS_ENV_KEY="$key" awk '
    BEGIN {
      q = sprintf("%c", 39)
      dq = sprintf("%c", 34)
      prefix = ENVIRON["LHS_ENV_KEY"] "="
    }
    index($0, prefix) == 1 {
      v = substr($0, length(prefix) + 1)
      sub(/\r$/, "", v)
      if (length(v) >= 2 && substr(v, 1, 1) == q && substr(v, length(v), 1) == q) {
        v = substr(v, 2, length(v) - 2)
      } else if (length(v) >= 2 && substr(v, 1, 1) == dq && substr(v, length(v), 1) == dq) {
        v = substr(v, 2, length(v) - 2)
        gsub(/\\"/, dq, v)
        gsub(/\\\\/, "\\", v)
      }
      print v
      exit
    }' "$file"
}

env_has() {
  local key="$1" file="${2:-$ENV_FILE}"
  [[ -f "$file" ]] && grep -q "^${key}=" "$file"
}

# Update or append KEY='value' without exposing the value in process argv,
# logs, or shell history. Only single-quote-safe values are accepted.
env_set() {
  local key="$1" value="$2" file="${3:-$ENV_FILE}"
  [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || die "invalid environment key: $key"
  case "$value" in
    *$'\n'*|*$'\r'*|*"'"*)
      die "value for $key contains a newline, CR, or single quote; refusing to write it to $file"
      ;;
  esac

  [[ -e "$file" ]] || (umask 077; : > "$file")
  local tmp
  tmp="$(mktemp "${file}.XXXXXX")"

  if ! LHS_ENV_KEY="$key" LHS_ENV_VALUE="$value" awk '
    BEGIN {
      q = sprintf("%c", 39)
      key = ENVIRON["LHS_ENV_KEY"]
      value = ENVIRON["LHS_ENV_VALUE"]
      prefix = key "="
      written = 0
    }
    index($0, prefix) == 1 {
      if (!written) {
        print prefix q value q
        written = 1
      }
      next
    }
    { print }
    END {
      if (!written) print prefix q value q
    }' "$file" > "$tmp"; then
    rm -f -- "$tmp"
    die "failed to update $file"
  fi

  chmod 600 -- "$tmp" 2>/dev/null || true
  mv -f -- "$tmp" "$file"
  chmod 600 -- "$file" 2>/dev/null || true
}

# Trim surrounding whitespace and a matching pair of single/double quotes.
normalize_value() {
  local value="$1"
  value="${value%$'\r'}"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  if [[ ${#value} -ge 2 ]]; then
    if [[ "${value:0:1}" == "'" && "${value: -1}" == "'" ]] ||
       [[ "${value:0:1}" == '"' && "${value: -1}" == '"' ]]; then
      value="${value:1:${#value}-2}"
    fi
  fi
  printf '%s' "$value"
}

# Find LHS_ASSET_KEY in a bare key file or an env-format file without printing
# the key. Prints the normalized candidate (possibly invalid/empty).
extract_asset_key() {
  local file="$1" line=""
  [[ -f "$file" && -r "$file" ]] || return 1
  line="$(grep -m1 -E '^[[:space:]]*(export[[:space:]]+)?LHS_ASSET_KEY=' "$file" 2>/dev/null || true)"
  if [[ -n "$line" ]]; then
    line="${line#*=}"
  else
    line="$(awk 'NF && $0 !~ /^[[:space:]]*#/ { print; exit }' "$file" 2>/dev/null || true)"
  fi
  normalize_value "$line"
}

# The server requires the standard base64 encoding of exactly 32 bytes.
validate_asset_key() {
  local key="$1" bytes
  [[ "$key" =~ ^[A-Za-z0-9+/]{43}=$ ]] || return 1
  bytes="$(printf '%s' "$key" | openssl base64 -d -A 2>/dev/null | wc -c | tr -d '[:space:]')" || return 1
  [[ "$bytes" == "32" ]]
}

gen_hex() {
  openssl rand -hex "$1"
}

acquire_images() {
  local source="$1" skip_pull="$2"
  if [[ "$source" == "registry" ]]; then
    if (( skip_pull )); then
      log "skipping image pulls (--skip-pull)"
    else
      run compose pull server web
    fi
  else
    if (( skip_pull )); then
      run compose build server web
    else
      run compose build --pull server web
    fi
  fi
}

ensure_data_dirs() {
  local data_dir="$1"
  [[ -n "$data_dir" && "$data_dir" == /* && "$data_dir" != "/" ]] || die "LHS_DATA_DIR must be an absolute path other than /"
  install -d -m 700 -- "$data_dir"
  install -d -m 700 -- \
    "$data_dir/postgres" \
    "$data_dir/redis" \
    "$data_dir/livekit" \
    "$data_dir/backups" \
    "$data_dir/state" \
    "$data_dir/certs" \
    "$data_dir/certs/letsencrypt"
  install -d -m 755 -- "$data_dir/certs/webroot"
}

# Create a temporary self-signed certificate. The marker file distinguishes it
# from a Let's Encrypt lineage so a later public install can replace it.
ensure_self_signed_cert() {
  local domain="$1" cert_root="$2"
  local live="$cert_root/live/$domain"
  local marker="$cert_root/.lhs-self-signed-$domain"

  if [[ -s "$live/fullchain.pem" && -s "$live/privkey.pem" ]]; then
    return 0
  fi

  log "generating a self-signed TLS certificate for $domain"
  install -d -m 700 -- "$live"
  if (( DRY_RUN )); then
    return 0
  fi

  local subject_alt_name="DNS:${domain},DNS:localhost,IP:127.0.0.1"
  if [[ "$domain" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]; then
    subject_alt_name="IP:${domain},DNS:localhost,IP:127.0.0.1"
  fi

  openssl req -x509 -nodes -newkey rsa:2048 -sha256 -days 825 \
    -keyout "$live/privkey.pem" \
    -out "$live/fullchain.pem" \
    -subj "/CN=${domain}" \
    -addext "subjectAltName=${subject_alt_name}" >/dev/null 2>&1 \
    || die "failed to generate a self-signed certificate for $domain"

  chmod 600 -- "$live/privkey.pem"
  chmod 644 -- "$live/fullchain.pem"
  printf '%s\n' "$domain" > "$marker"
  chmod 600 -- "$marker"
}

remove_self_signed_lineage() {
  local domain="$1" cert_root="$2"
  local marker="$cert_root/.lhs-self-signed-$domain"
  [[ -f "$marker" ]] || return 0
  log "removing the temporary self-signed certificate lineage for $domain"
  rm -rf -- "$cert_root/live/$domain" "$cert_root/archive/$domain" "$cert_root/conf/$domain" "$marker"
}

# Render the LiveKit template from the current deploy/.env. Secret values are
# read into shell variables and never passed on a command line.
render_livekit_config() {
  local template="$1" target="$2"
  local key secret use_external node_ip line tmp

  key="$(env_get LIVEKIT_API_KEY)"
  secret="$(env_get LIVEKIT_API_SECRET)"
  use_external="$(env_get LIVEKIT_USE_EXTERNAL_IP)"
  node_ip="$(env_get LIVEKIT_NODE_IP)"
  [[ -n "$key" && -n "$secret" ]] || die "LIVEKIT_API_KEY / LIVEKIT_API_SECRET are missing from $ENV_FILE"
  [[ "$use_external" == "true" || "$use_external" == "false" ]] || die "LIVEKIT_USE_EXTERNAL_IP must be true or false"
  if [[ -n "$node_ip" && ! "$node_ip" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
    die "LIVEKIT_NODE_IP must be an IPv4 address or empty"
  fi

  install -d -m 700 -- "$(dirname -- "$target")"
  tmp="$(mktemp "${target}.XXXXXX")"

  while IFS= read -r line || [[ -n "$line" ]]; do
    if [[ "$line" == *'${LIVEKIT_NODE_IP}'* && -z "$node_ip" ]]; then
      continue
    fi
    line="${line//'${LIVEKIT_API_KEY}'/$key}"
    line="${line//'${LIVEKIT_API_SECRET}'/$secret}"
    line="${line//'${LIVEKIT_USE_EXTERNAL_IP}'/$use_external}"
    line="${line//'${LIVEKIT_NODE_IP}'/$node_ip}"
    printf '%s\n' "$line"
  done < "$template" > "$tmp"

  if grep -qE '\$\{LIVEKIT_(API_KEY|API_SECRET|USE_EXTERNAL_IP|NODE_IP)\}' "$tmp"; then
    rm -f -- "$tmp"
    die "unresolved placeholder in rendered LiveKit configuration"
  fi
  chmod 600 -- "$tmp"
  mv -f -- "$tmp" "$target"
  chmod 600 -- "$target"
}

# Wait for one compose service to report healthy (or running if no healthcheck).
# Usage: wait_for_service_health <service> [timeout-seconds]
wait_for_service_health() {
  local service="$1" timeout="${2:-240}" deadline cid state health
  deadline=$((SECONDS + timeout))

  while (( SECONDS < deadline )); do
    cid="$(compose ps -q "$service" 2>/dev/null | head -n1 || true)"
    if [[ -n "$cid" ]]; then
      state="$(docker inspect --format '{{.State.Status}}' "$cid" 2>/dev/null || true)"
      health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid" 2>/dev/null || true)"
      case "$health" in
        healthy)
          return 0
          ;;
        none)
          [[ "$state" == "running" ]] && return 0
          ;;
      esac
      if [[ "$state" == "exited" || "$state" == "dead" ]]; then
        warn "service '$service' stopped before becoming healthy (state: $state)"
        return 1
      fi
    fi
    sleep 2
  done

  warn "timed out waiting for service '$service' to become healthy"
  return 1
}

wait_for_stack() {
  local service
  for service in "$@"; do
    log "waiting for $service to become healthy"
    wait_for_service_health "$service" 240 || return 1
  done
}

show_failed_health() {
  warn "recent service status:"
  compose ps >&2 || true
  warn "inspect logs with: $(printf '%q ' docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" logs --tail 100) <service>"
}
