#!/usr/bin/env bash
# First-run / idempotent setup for a LiveHouseStage Docker deployment.
# Installs Docker Engine + Compose on Ubuntu/Debian when missing, creates
# deploy/.env (mode 600) and a self-signed or Let's Encrypt certificate, starts
# the stack and waits for health.
set -Eeuo pipefail
set +x

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy/_common.sh
source "$SCRIPT_DIR/_common.sh"

MODE_ARG=""
DOMAIN_ARG=""
EMAIL_ARG=""
DATA_DIR_ARG=""
VERSION_ARG=""
IMAGE_SOURCE_ARG=""
SKIP_PULL=0
NON_INTERACTIVE=0
DRY_RUN=0

usage() {
  cat <<'EOF'
Usage: sudo deploy/bootstrap.sh [options]

Options:
  --mode public|local     public = domain + Let's Encrypt; local = self-signed
  --domain NAME           domain name (public), or localhost/LAN IP (local)
  --email ADDRESS         Let's Encrypt contact / default sender address
  --data-dir PATH         persistent data directory (default /var/lib/livehousestage)
  --version TAG           application image tag (default: existing value or "local")
  --image-source SRC      build (default) or registry (pull prebuilt images)
  --skip-pull             pass --no-pull behaviour to build, or skip pulls
  --non-interactive       never prompt; fail if a required value is missing
  --dry-run               print the plan without changing files or containers
  -h, --help              show this help

LHS_ASSET_KEY is never generated or rotated here. The existing
content/backgrounds key is taken from deploy/.env, the LHS_ASSET_KEY
environment variable, the repository-root .env file, or an interactive prompt.
EOF
}

while (( $# > 0 )); do
  case "$1" in
    --mode) [[ $# -ge 2 ]] || die "--mode needs a value"; MODE_ARG="$2"; shift 2 ;;
    --mode=*) MODE_ARG="${1#*=}"; shift ;;
    --domain) [[ $# -ge 2 ]] || die "--domain needs a value"; DOMAIN_ARG="$2"; shift 2 ;;
    --domain=*) DOMAIN_ARG="${1#*=}"; shift ;;
    --email) [[ $# -ge 2 ]] || die "--email needs a value"; EMAIL_ARG="$2"; shift 2 ;;
    --email=*) EMAIL_ARG="${1#*=}"; shift ;;
    --data-dir) [[ $# -ge 2 ]] || die "--data-dir needs a value"; DATA_DIR_ARG="$2"; shift 2 ;;
    --data-dir=*) DATA_DIR_ARG="${1#*=}"; shift ;;
    --version) [[ $# -ge 2 ]] || die "--version needs a value"; VERSION_ARG="$2"; shift 2 ;;
    --version=*) VERSION_ARG="${1#*=}"; shift ;;
    --image-source) [[ $# -ge 2 ]] || die "--image-source needs a value"; IMAGE_SOURCE_ARG="$2"; shift 2 ;;
    --image-source=*) IMAGE_SOURCE_ARG="${1#*=}"; shift ;;
    --skip-pull) SKIP_PULL=1; shift ;;
    --non-interactive) NON_INTERACTIVE=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown argument: $1 (try --help)" ;;
  esac
done
export DRY_RUN

normalize_domain() {
  printf '%s' "$1" | tr '[:upper:]' '[:lower:]'
}

validate_domain() {
  local candidate="$1"
  [[ -n "$candidate" && ${#candidate} -le 253 ]] || return 1
  [[ "$candidate" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || return 1
  [[ "$candidate" != *..* && "$candidate" != *.-* && "$candidate" != *-.* ]] || return 1
}

is_ipv4() {
  [[ "$1" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]
}

validate_email() {
  [[ "$1" =~ ^[^[:space:]@]+@[^[:space:]@]+$ ]]
}

validate_version() {
  [[ "$1" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]]
}

is_placeholder() {
  local value="$1"
  [[ -z "$value" || "$value" == *REPLACE* || "$value" == change-me* || "$value" == *CHANGE_ME* ]]
}

prompt_value() {
  local prompt="$1" default="${2:-}" answer=""
  if (( NON_INTERACTIVE )) || [[ ! -t 0 ]]; then
    return 1
  fi
  if [[ -n "$default" ]]; then
    read -r -p "$prompt [$default]: " answer || true
    printf '%s' "${answer:-$default}"
  else
    read -r -p "$prompt: " answer || true
    printf '%s' "$answer"
  fi
}

ensure_host_tools() {
  local missing=0 command_name
  for command_name in openssl tar gzip; do
    command -v "$command_name" >/dev/null 2>&1 || missing=1
  done
  (( missing )) || return 0
  command -v apt-get >/dev/null 2>&1 || die "missing required tools (openssl/tar/gzip) and apt-get is not available"
  log "installing missing base tools"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y --no-install-recommends ca-certificates curl openssl tar gzip
}

install_docker_if_needed() {
  local need_install=0
  command -v docker >/dev/null 2>&1 || need_install=1
  if ! docker compose version >/dev/null 2>&1; then
    need_install=1
  fi

  if (( need_install )); then
    if (( DRY_RUN )); then
      log "would install Docker Engine and the Compose plugin (dry run)"
      return 0
    fi
    command -v apt-get >/dev/null 2>&1 || die "Docker/Compose is missing and apt-get is unavailable; install Docker Engine and Compose manually"
    # shellcheck disable=SC1091
    . /etc/os-release
    case "${ID:-}" in
      ubuntu|debian) ;;
      *) die "automatic Docker installation supports Ubuntu and Debian only (detected: ${ID:-unknown})" ;;
    esac
    local arch
    arch="$(dpkg --print-architecture)"
    log "installing Docker Engine and the Docker Compose plugin"
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -y
    apt-get install -y --no-install-recommends ca-certificates curl gnupg openssl tar gzip
    install -m 0755 -d /etc/apt/keyrings
    if [[ ! -s /etc/apt/keyrings/docker.asc ]]; then
      curl -fsSL "https://download.docker.com/linux/${ID}/gpg" -o /etc/apt/keyrings/docker.asc \
        || die "failed to download the Docker repository signing key"
      chmod a+r /etc/apt/keyrings/docker.asc
    fi
    printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n' \
      "$arch" "$ID" "${VERSION_CODENAME:?cannot determine VERSION_CODENAME}" \
      > /etc/apt/sources.list.d/docker.list
    apt-get update -y
    apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  fi

  if ! docker info >/dev/null 2>&1; then
    if command -v systemctl >/dev/null 2>&1; then
      systemctl enable --now docker >/dev/null 2>&1 || true
    fi
  fi
  docker info >/dev/null 2>&1 || die "Docker daemon is not running; start it with 'systemctl start docker' and rerun"
  docker compose version >/dev/null 2>&1 || die "the Docker Compose plugin is not available"
}

# ---------------------------------------------------------------------------
# Resolve configuration
# ---------------------------------------------------------------------------
ENV_EXISTS=0
if [[ -f "$ENV_FILE" ]]; then
  ENV_EXISTS=1
  if (( ! DRY_RUN )); then
    chmod 600 -- "$ENV_FILE" 2>/dev/null || true
  fi
fi

existing_mode="$(env_get LHS_MODE)"
existing_domain="$(normalize_domain "$(env_get LHS_DOMAIN)")"
existing_email="$(env_get LHS_ACME_EMAIL)"
existing_data_dir="$(env_get LHS_DATA_DIR)"
existing_version="$(env_get LHS_VERSION)"
existing_image_source="$(env_get LHS_IMAGE_SOURCE)"
existing_server_image="$(env_get LHS_SERVER_IMAGE)"
existing_web_image="$(env_get LHS_WEB_IMAGE)"
existing_node_ip="$(env_get LIVEKIT_NODE_IP)"

mode="${MODE_ARG:-$existing_mode}"
if [[ -z "$mode" ]]; then
  mode="$(prompt_value "Deployment mode (public/local)" "public")" || die "missing --mode (public or local)"
fi
case "$mode" in public|local) ;; *) die "--mode must be public or local";; esac

domain="$(normalize_domain "${DOMAIN_ARG:-$existing_domain}")"
if [[ -z "$domain" ]]; then
  if [[ "$mode" == "local" ]]; then
    domain="localhost"
  else
    domain="$(prompt_value "Public domain name (DNS must point to this host)")" || die "missing --domain for public mode"
    domain="$(normalize_domain "$domain")"
  fi
fi
validate_domain "$domain" || die "invalid domain/hostname: $domain"
if [[ "$mode" == "public" ]]; then
  [[ "$domain" == *.* && "$domain" != "localhost" ]] || die "public mode needs a DNS name, not localhost or an IP address"
  is_ipv4 "$domain" && die "public mode needs a DNS name, not an IP address"
fi

email="${EMAIL_ARG:-$existing_email}"
if [[ -z "$email" ]]; then
  if [[ "$mode" == "public" ]]; then
    email="$(prompt_value "Let's Encrypt contact email")" || die "missing --email for public mode"
  else
    email="admin@${domain}"
  fi
fi
validate_email "$email" || die "invalid email address: $email"

data_dir="${DATA_DIR_ARG:-$existing_data_dir}"
[[ -n "$data_dir" ]] || data_dir="/var/lib/livehousestage"
[[ "$data_dir" == /* && "$data_dir" != "/" ]] || die "--data-dir must be an absolute path other than /"
data_dir="$(realpath -m -- "$data_dir")"
if [[ "$data_dir" == "$REPO_ROOT" || "$data_dir" == "$REPO_ROOT/"* ]]; then
  die "--data-dir must be outside the repository checkout ($REPO_ROOT)"
fi

if [[ -n "$IMAGE_SOURCE_ARG" ]]; then
  image_source="$IMAGE_SOURCE_ARG"
elif [[ -n "$existing_image_source" ]]; then
  image_source="$existing_image_source"
else
  image_source="build"
fi
case "$image_source" in build|registry) ;; *) die "--image-source must be build or registry";; esac

version="${VERSION_ARG:-$existing_version}"
if [[ -n "$version" ]]; then
  validate_version "$version" || die "invalid --version tag: $version"
fi
if [[ "$image_source" == "registry" ]]; then
  [[ -n "$version" && "$version" != "local" && "$version" != "latest" ]] || die "registry mode requires --version (a release tag, not local/latest)"
else
  [[ -n "$version" ]] || version="local"
fi

if [[ "$image_source" == "registry" ]]; then
  if [[ -z "$existing_server_image" || "$existing_server_image" == "livehousestage-server" || "$existing_server_image" == "livehousestage-web" ]]; then
    server_image="ghcr.io/nami-mizu/livehousestage-server"
    web_image="ghcr.io/nami-mizu/livehousestage-web"
  else
    server_image="$existing_server_image"
    web_image="${existing_web_image:-ghcr.io/nami-mizu/livehousestage-web}"
  fi
else
  if [[ -z "$existing_server_image" || "$existing_server_image" == ghcr.io/* ]]; then
    server_image="livehousestage-server"
    web_image="livehousestage-web"
  else
    server_image="$existing_server_image"
    web_image="${existing_web_image:-livehousestage-web}"
  fi
fi

# LHS_ASSET_KEY is reused, never generated or rotated.
asset_key=""
existing_env_asset="$(env_get LHS_ASSET_KEY)"
if [[ -n "$existing_env_asset" ]]; then
  asset_key="$(normalize_value "$existing_env_asset")"
  validate_asset_key "$asset_key" \
    || die "the existing LHS_ASSET_KEY in $ENV_FILE is invalid; refusing to replace it (restore the original encryption key)"
else
  candidate=""
  if [[ -n "${LHS_ASSET_KEY:-}" ]]; then
    candidate="$(normalize_value "$LHS_ASSET_KEY")"
  elif [[ -f "$REPO_ROOT/.env" ]]; then
    candidate="$(extract_asset_key "$REPO_ROOT/.env" || true)"
  fi
  if [[ -z "$candidate" ]]; then
    (( NON_INTERACTIVE )) && die "LHS_ASSET_KEY is required. Export it or put it in $REPO_ROOT/.env with --non-interactive"
    [[ -t 0 ]] || die "LHS_ASSET_KEY is required (no interactive terminal available)"
    printf 'LHS_ASSET_KEY for the existing encrypted backgrounds (input hidden): ' >&2
    read -r -s candidate || candidate=""
    printf '\n' >&2
    candidate="$(normalize_value "$candidate")"
  fi
  validate_asset_key "$candidate" \
    || die "LHS_ASSET_KEY must be the existing 32-byte key, standard base64 encoded (44 characters ending in '='); it was not changed"
  asset_key="$candidate"
fi

# ---------------------------------------------------------------------------
# Secrets: reuse real values, replace only absent/obvious placeholders.
# ---------------------------------------------------------------------------
postgres_db="$(env_get POSTGRES_DB)"; [[ -n "$postgres_db" ]] || postgres_db="livehousestage"
postgres_user="$(env_get POSTGRES_USER)"; [[ -n "$postgres_user" ]] || postgres_user="livehousestage"
postgres_password="$(env_get POSTGRES_PASSWORD)"
redis_password="$(env_get REDIS_PASSWORD)"
livekit_api_key="$(env_get LIVEKIT_API_KEY)"
livekit_api_secret="$(env_get LIVEKIT_API_SECRET)"

if [[ -s "$data_dir/postgres/PG_VERSION" ]]; then
  is_placeholder "$postgres_password" && die "existing Postgres data was found in $data_dir/postgres but POSTGRES_PASSWORD is missing/placeholder; restore the original deploy/.env instead of generating a new password"
fi
if is_placeholder "$postgres_password"; then
  postgres_password="$(gen_hex 24)"
  log "generated POSTGRES_PASSWORD"
fi
if is_placeholder "$redis_password"; then
  redis_password="$(gen_hex 24)"
  log "generated REDIS_PASSWORD"
fi
if is_placeholder "$livekit_api_key" || is_placeholder "$livekit_api_secret"; then
  livekit_api_key="LHS$(gen_hex 6)"
  livekit_api_secret="$(gen_hex 32)"
  log "generated LIVEKIT_API_KEY / LIVEKIT_API_SECRET"
fi

smtp_url="$(env_get LHS_SMTP_URL)"; [[ -n "$smtp_url" ]] || smtp_url="smtp://mailpit:1025"
email_from="$(env_get LHS_EMAIL_FROM)"; [[ -n "$email_from" ]] || email_from="LiveHouseStage <no-reply@${domain}>"
mailpit_ui_port="$(env_get LHS_MAILPIT_UI_PORT)"; [[ -n "$mailpit_ui_port" ]] || mailpit_ui_port="8025"
living_rooms="$(env_get LHS_LIVING_ROOMS)"; [[ -n "$living_rooms" ]] || living_rooms="12"
bedroom_rooms="$(env_get LHS_BEDROOM_ROOMS)"; [[ -n "$bedroom_rooms" ]] || bedroom_rooms="8"
secure_cookie="$(env_get LHS_SECURE_COOKIE)"; [[ -n "$secure_cookie" ]] || secure_cookie="true"
trust_proxy="$(env_get LHS_TRUST_PROXY)"; [[ -n "$trust_proxy" ]] || trust_proxy="true"

node_ip="$existing_node_ip"
if [[ "$mode" == "public" ]]; then
  # Forget a value that local mode may have derived from its domain.
  if [[ -n "$node_ip" ]]; then
    if [[ "$node_ip" == "127.0.0.1" && "$existing_mode" == "local" ]] || [[ "$node_ip" == "$existing_domain" && "$existing_mode" == "local" ]] || [[ "$node_ip" == "$existing_domain" && "$existing_domain" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      node_ip=""
    fi
  fi
else
  if [[ -z "$node_ip" ]]; then
    if is_ipv4 "$domain"; then
      node_ip="$domain"
    elif [[ "$domain" == "localhost" ]]; then
      node_ip="127.0.0.1"
    fi
  fi
fi
if [[ -n "$node_ip" ]] && ! is_ipv4 "$node_ip"; then
  die "LIVEKIT_NODE_IP must be an IPv4 address or empty"
fi

public_url="https://${domain}"
livekit_url="wss://${domain}/livekit"
use_external="$( [[ "$mode" == "public" ]] && printf 'true' || printf 'false' )"

if (( DRY_RUN )); then
  cat <<EOF
[dry-run] LiveHouseStage bootstrap plan
  mode:            $mode
  domain:          $domain
  data dir:        $data_dir
  image source:    $image_source
  version:         $version
  server image:    $server_image:$version
  web image:       $web_image:$version
  public URL:      $public_url
  LiveKit URL:     $livekit_url
  TLS:             $(if [[ "$mode" == public ]]; then printf 'Let'"'"'s Encrypt (certbot)'; else printf 'self-signed'; fi)
  Mailpit UI:      http://127.0.0.1:${mailpit_ui_port}
No files, secrets, containers or certificates were changed.
EOF
  exit 0
fi

# ---------------------------------------------------------------------------
# Preflight, install tools, write configuration
# ---------------------------------------------------------------------------
require_root
require_cmd openssl awk sed grep tar gzip
ensure_host_tools
install_docker_if_needed
ensure_data_dirs "$data_dir"

if [[ "$mode" == "public" && "$smtp_url" == "smtp://mailpit:1025" ]]; then
  warn "public mode is using the bundled Mailpit SMTP capture; account emails will not be delivered. Set a real LHS_SMTP_URL before inviting users."
fi

log "writing $ENV_FILE (mode 600; values are not printed)"
env_set COMPOSE_PROJECT_NAME livehousestage
env_set LHS_MODE "$mode"
env_set LHS_DOMAIN "$domain"
env_set LHS_ACME_EMAIL "$email"
env_set LHS_DATA_DIR "$data_dir"
env_set LHS_IMAGE_SOURCE "$image_source"
env_set LHS_VERSION "$version"
env_set LHS_SERVER_IMAGE "$server_image"
env_set LHS_WEB_IMAGE "$web_image"
env_set LHS_PUBLIC_URL "$public_url"
env_set LIVEKIT_URL "$livekit_url"
env_set POSTGRES_DB "$postgres_db"
env_set POSTGRES_USER "$postgres_user"
env_set POSTGRES_PASSWORD "$postgres_password"
env_set REDIS_PASSWORD "$redis_password"
env_set LIVEKIT_API_KEY "$livekit_api_key"
env_set LIVEKIT_API_SECRET "$livekit_api_secret"
env_set LIVEKIT_USE_EXTERNAL_IP "$use_external"
env_set LIVEKIT_NODE_IP "$node_ip"
env_set LHS_SMTP_URL "$smtp_url"
env_set LHS_EMAIL_FROM "$email_from"
env_set LHS_MAILPIT_UI_PORT "$mailpit_ui_port"
env_set LHS_ASSET_KEY "$asset_key"
env_set LHS_LIVING_ROOMS "$living_rooms"
env_set LHS_BEDROOM_ROOMS "$bedroom_rooms"
env_set LHS_SECURE_COOKIE "$secure_cookie"
env_set LHS_TRUST_PROXY "$trust_proxy"
chmod 600 -- "$ENV_FILE"

render_livekit_config "$DEPLOY_DIR/livekit.yaml" "$data_dir/livekit/livekit.yaml"

cert_root="$data_dir/certs/letsencrypt"
live_cert="$cert_root/live/$domain/fullchain.pem"
marker="$cert_root/.lhs-self-signed-$domain"

if [[ "$mode" == "public" ]]; then
  if [[ -f "$marker" || ! -s "$live_cert" ]]; then
    # certbot-init uses standalone HTTP on port 80, so stop the web container.
    if [[ -n "$(compose ps -q web 2>/dev/null || true)" ]]; then
      log "stopping web temporarily while requesting the certificate"
      run compose stop web
    fi
    remove_self_signed_lineage "$domain" "$cert_root"
    log "requesting a Let's Encrypt certificate for $domain (ports 80 must be reachable)"
    if ! run compose --profile init run --rm --service-ports certbot-init; then
      die "Let's Encrypt issuance failed; check that DNS points to this host and port 80 is open, then rerun bootstrap"
    fi
    [[ -s "$live_cert" && -s "$cert_root/live/$domain/privkey.pem" ]] \
      || die "certbot reported success but the certificate for $domain is missing"
  else
    log "using the existing certificate for $domain"
  fi
else
  ensure_self_signed_cert "$domain" "$cert_root"
fi

log "acquiring images"
if ! acquire_images "$image_source" "$SKIP_PULL"; then
  die "failed to acquire application images; the running stack was not changed"
fi

log "starting the stack"
if ! run compose up -d --remove-orphans; then
  compose ps >&2 || true
  die "docker compose up failed"
fi
# A re-rendered livekit.yaml is a bind mount, so Compose may consider the
# service unchanged and leave the old process running. Restart it to be sure
# it has read the current config (signaling is briefly unavailable).
if ! run compose restart livekit >/dev/null; then
  warn "could not restart livekit; it may still be using the previous config"
fi

if ! wait_for_stack postgres redis server web; then
  show_failed_health
  die "the stack did not become healthy; fix the issue and rerun bootstrap (it is safe to rerun)"
fi
# LiveKit's healthcheck depends on utilities in its image; report it without
# failing an otherwise healthy web/API deployment.
if ! wait_for_service_health livekit 90; then
  warn "LiveKit has not reported healthy yet; inspect: docker compose logs livekit"
fi
if ! wait_for_service_health mailpit 60; then
  warn "Mailpit has not reported healthy yet; inspect: docker compose logs mailpit"
fi

cat <<EOF
LiveHouseStage is running.

  Web:          $public_url
  API health:   $public_url/api/health
  LiveKit URL:  $livekit_url
  Mode:         $mode
  Data dir:     $data_dir
  Mailpit UI:   http://127.0.0.1:${mailpit_ui_port}
  Backups:      $data_dir/backups (use deploy/backup.sh)

No administrator account is created by this script. Self-signed local
certificates trigger a browser warning; public mode certificates are renewed
by the certbot service. Run deploy/update.sh for version updates and see
deploy/README.md for operations.
EOF
