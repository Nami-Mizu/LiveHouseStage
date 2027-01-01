# LiveHouseStage production deployment

Production artifacts for running LiveHouseStage with Docker Compose on a single
Linux host. The stack contains PostgreSQL 16, Redis 7, LiveKit, the Fastify API
server, an Nginx-served Web build, a bundled Mailpit SMTP capture service and
certbot. TLS is terminated by Nginx.

The design follows [docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md) where practical.
The application source is not modified by anything in this directory.

## Files

| File | Purpose |
| --- | --- |
| `Dockerfile.server` | Builds the API image from the repository root. Installs all server dependencies (including `tsx`), copies server source, migrations and `content/backgrounds`, and runs the TypeScript server with Node 26 and `tsx`. |
| `Dockerfile.web` | Builds the Vite app and serves `apps/web/dist` with Nginx. The Nginx entrypoint renders the template and reloads every six hours for renewed certificates. |
| `docker-compose.yml` | Complete stack. All state is below `LHS_DATA_DIR`; only Nginx, LiveKit RTC ports and a loopback-only Mailpit UI are published. |
| `nginx/default.conf` | HTTP-to-HTTPS redirect, ACME webroot, SPA fallback, `/api/` and `/ws` proxies, and `/livekit/` signaling proxy. |
| `livekit.yaml` | Template rendered by `bootstrap.sh` to `${LHS_DATA_DIR}/livekit/livekit.yaml`. It is not usable before rendering. |
| `.env.example` | Reference for every setting. Do not deploy it unchanged. |
| `bootstrap.sh` | Installs Docker/Compose on Ubuntu or Debian when needed, creates `deploy/.env`, renders LiveKit config, issues a certificate, starts the stack and waits for health. Idempotent. |
| `update.sh` | Backs up, changes image tag, pulls/builds, recreates, health-checks and rolls back the tag on failure. |
| `backup.sh` | Timestamped PostgreSQL dump plus deployment configuration, written with mode `600`. |
| `restore.sh` | Restores a database backup into the running stack in one transaction after taking a safety backup. |
| `_common.sh` / `nginx/entrypoint.sh` | Internal helpers; not run directly. |

## Requirements

- Linux (Ubuntu or Debian for automatic Docker installation; other
  distributions need Docker Engine and the Compose plugin installed manually).
- `root`/`sudo` for bootstrap, update, backup and restore.
- Inbound TCP 80 and 443. Inbound TCP/UDP 7881 and UDP 50000-50100 for LiveKit
  media. Outbound HTTPS for image pulls and SMTP to your mail relay.
- Public mode additionally needs a DNS name pointing at the host, port 80
  reachable from the Internet for the initial Let's Encrypt challenge, and a
  real SMTP relay if account emails must be delivered.
- The existing `LHS_ASSET_KEY` that encrypted `content/backgrounds`.

## Quick start

Public mode (a DNS name such as `live.example.com` must already point at the
host):

```bash
cd LiveHouseStage
sudo deploy/bootstrap.sh --mode public --domain live.example.com --email admin@example.com
```

Local mode (self-signed HTTPS; no public DNS required):

```bash
cd LiveHouseStage
sudo deploy/bootstrap.sh --mode local
# or, to use a LAN address:
sudo deploy/bootstrap.sh --mode local --domain 192.168.1.20
```

`bootstrap.sh` takes `LHS_ASSET_KEY` from, in order: the existing
`deploy/.env`, the `LHS_ASSET_KEY` environment variable, the repository-root
`.env` (the normal case for this repository), or a hidden interactive prompt.
It validates the standard-base64 32-byte key and **never generates or rotates
it**; if the value is invalid it stops rather than letting encrypted backgrounds
become unreadable. Other secrets (database password, Redis password, LiveKit key
pair) are generated when absent and are never printed.

Useful bootstrap options:

```bash
deploy/bootstrap.sh --help
sudo deploy/bootstrap.sh --mode public --domain live.example.com --email admin@example.com --dry-run
# Pull prebuilt images instead of building from this checkout:
sudo deploy/bootstrap.sh --mode public --domain live.example.com --email admin@example.com \
  --image-source registry --version 0.1.0
```

The default `LHS_DATA_DIR` is `/var/lib/livehousestage`; it must be an absolute
path outside the repository checkout. Change it with `--data-dir`. The bootstrap
creates subdirectories with `700` permissions (except the ACME webroot, which
Nginx must read) and writes `deploy/.env` with mode `600`.

No administrator account is created by bootstrap; use the application's normal
registration/account flow after the site is up. Public deployments should
replace the bundled Mailpit SMTP capture with a real relay before inviting
users.

## Modes and TLS

| | `public` | `local` |
| --- | --- | --- |
| Domain | Required DNS name; `localhost` and IPs are rejected | Defaults to `localhost`; a LAN IP is allowed |
| Certificate | Let's Encrypt via the one-off `certbot-init` service, then renewed by the `certbot` service | Self-signed certificate generated with `openssl`, including localhost/127.0.0.1 SANs and the configured domain/IP |
| Cookies / proxy | `LHS_SECURE_COOKIE=true`, `LHS_TRUST_PROXY=true` | Same; both modes are served over HTTPS |
| LiveKit | `use_external_ip: true` for public-IP discovery via STUN | `use_external_ip: false`; `127.0.0.1` or the LAN IP is used as `node_ip` when possible |
| Browser trust | Trusted publicly | Browser warning; trust the certificate manually for LAN clients |

Public mode's initial certificate is obtained with certbot's standalone HTTP-01
challenge on port 80. `bootstrap.sh` briefly stops the Web container if it is
running, so port 80 is free. Renewal uses the Nginx ACME webroot. **Port 80 must
remain reachable for renewals.** Certificates live under
`${LHS_DATA_DIR}/certs/letsencrypt`; Nginx reloads every six hours to pick up a
renewed certificate. In local mode the certbot service starts but does nothing
unless a Let's Encrypt lineage exists.

To switch modes later, run bootstrap/update with both values, for example
`sudo deploy/bootstrap.sh --mode local --domain localhost` or
`sudo deploy/update.sh --mode public --domain live.example.com --email admin@example.com`.
Switching from `public` to `local` keeps an existing certificate rather than
replacing it. Switching from `local` to `public` replaces the temporary
self-signed lineage with a Let's Encrypt lineage.

For a LAN deployment, pass the LAN IP as `--domain` so the Web URL, LiveKit URL
and certificate use it, and ensure `LIVEKIT_NODE_IP` in `deploy/.env` is that
IP (bootstrap derives it for IP domains when the value is empty). If the host
is behind NAT, set `LIVEKIT_NODE_IP` to the public IP and forward
7881/tcp+udp and 50000-50100/udp.

## Ports and network exposure

| Port | Service | Exposure |
| --- | --- | --- |
| 80/tcp | Nginx redirect / ACME | Public |
| 443/tcp | Nginx HTTPS | Public |
| 7881/tcp, 7881/udp | LiveKit RTC TCP fallback and UDP | Public |
| 50000-50100/udp | LiveKit media range | Public (must match `livekit.yaml`) |
| 8787/tcp | API server | Compose network only (`expose`) |
| 7880/tcp | LiveKit signaling | Compose network only; proxied at `/livekit/` |
| 5432/tcp | PostgreSQL | Compose network only |
| 6379/tcp | Redis | Compose network only |
| 8025/tcp | Mailpit UI | `127.0.0.1` only (`LHS_MAILPIT_UI_PORT`) |
| 1025/tcp | Mailpit SMTP | Compose network only |

The public endpoints are HTTPS on the configured domain, WebSocket `/ws` on the
same origin, and LiveKit signaling at `wss://<domain>/livekit` (Nginx proxy).
LiveKit media goes directly to the published RTC ports, not through Nginx.

## Configuration

`deploy/.env` is generated by bootstrap and is the single Compose env file.
`.env.example` documents every variable, including the required
`POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `LHS_ASSET_KEY`, `LIVEKIT_API_KEY`,
`LIVEKIT_API_SECRET`, `LHS_PUBLIC_URL`, `LIVEKIT_URL`, `LHS_SMTP_URL` and
`LHS_EMAIL_FROM`. `DATABASE_URL` and `REDIS_URL` are assembled inside
`docker-compose.yml`; `LHS_HOST`, `LHS_PORT` and `LHS_BACKGROUND_DIR` are fixed
for the container network.

Room backgrounds follow the server's clock (06:00–17:00 day, 17:00–23:00 night,
23:00–06:00 midnight). In Docker the default time zone is usually UTC; set
`LHS_SCENE_TIMEZONE` (an IANA name such as `Asia/Shanghai`) in `deploy/.env` when
the schedule should follow a specific region's local time instead. It is optional
and defaults to the container's local time zone.

Custom Live2D avatars are read from `LHS_AVATAR_DIR`. The server image copies
the repository's `content/avatars/custom` directory to
`/app/content/avatars/custom`, and Compose defaults `LHS_AVATAR_DIR` to that
path. To add models to a running deployment, either rebuild the image or
bind-mount a host directory at that path. Model files are not committed to Git.
Only signed-in users can list and fetch models; each viewer's selection is kept
in their browser and does not change how other players see them.

Important notes:

- **Never rotate `LHS_ASSET_KEY`** for an existing `content/backgrounds` set.
  Bootstrap refuses to replace it. Keep it in the backup and in a safe password
  manager: without it, encrypted backgrounds cannot be served.
- `LHS_PUBLIC_URL` is the public Web origin used in account email links.
- `LIVEKIT_URL` must be the browser-visible `wss://<domain>/livekit`.
- For public mode set a real outbound SMTP URL (`smtp://` or `smtps://`), for
  example `smtps://user:password@smtp.example.com:465`. The default
  `smtp://mailpit:1025` only captures mail inside the stack.
- Password/secret values must not contain single quotes or newlines. Bootstrap
  generates hex/URL-safe values, so generated credentials are safe. Values in
  `.env` are single-quoted by bootstrap.
- Root `.env` is only a source for the existing asset key; do not use it as the
  deployment environment.

## Images and updates

Default `LHS_IMAGE_SOURCE=build` builds `deploy/Dockerfile.server` and
`deploy/Dockerfile.web` from this checkout with the tag in `LHS_VERSION`
(default `local`). Registry mode pulls
`ghcr.io/nami-mizu/livehousestage-server:<version>` and
`ghcr.io/nami-mizu/livehousestage-web:<version>` (or the image names in
`deploy/.env`). `latest` is rejected for registry mode.

```bash
# Build and deploy the current checkout with a new tag
sudo deploy/update.sh --version 0.1.0

# Pull a published release
sudo deploy/update.sh --version 0.1.0          # with LHS_IMAGE_SOURCE=registry in .env
# or let bootstrap create a registry deployment:
sudo deploy/bootstrap.sh --mode public --domain live.example.com --email admin@example.com \
  --image-source registry --version 0.1.0

# Roll back one image transition
sudo deploy/update.sh --rollback

# Change configuration (backup first, then bootstrap)
sudo deploy/update.sh --mode local --domain localhost
```

`update.sh` takes a backup before changing anything unless `--skip-backup` is
given. It pulls/builds, recreates containers, waits for PostgreSQL, Redis,
server and Web health, and automatically switches the tag back if the new
images fail to start or become unhealthy. It records only the immediately
previous tag in `${LHS_DATA_DIR}/state/previous-version`. Database migrations
run on server startup and are **not reverted** by a tag rollback, so a rollback
after a schema migration may not be compatible. In build mode, rollback requires
the previous tag's images to still exist locally; update normally only retags a
newly built image and keeps the old tag. Configuration changes delegate to
bootstrap and do not update the rollback tag record.

The server runs TypeScript directly with `node --import tsx` and development
dependencies installed in the image. This avoids a separate compile artifact
but means the runtime image is larger and includes dev dependencies. The
application is not modified to change this.

## Operations

Use Compose with the deployment env file:

```bash
cd LiveHouseStage/deploy
alias lhs='docker compose --project-name livehousestage --project-directory . --env-file .env -f docker-compose.yml'
sudo docker compose --project-name livehousestage --project-directory . --env-file .env -f docker-compose.yml ps
sudo docker compose --project-name livehousestage --project-directory . --env-file .env -f docker-compose.yml logs -f server
```

(Or run `sudo docker compose -f deploy/docker-compose.yml --env-file deploy/.env ...`
from the repository root; the Compose file uses absolute `LHS_DATA_DIR` paths,
so host-path resolution does not depend on the current directory.)

- **Status/health:** `docker compose ... ps`. PostgreSQL, Redis, server, Web
  and LiveKit have healthchecks. Mailpit also has one.
- **Logs:** `docker compose ... logs --tail 200 <service>`; never paste
  `deploy/.env` into a log or ticket.
- **Restart:** `docker compose ... restart <service>`. On a host reboot the
  `restart: unless-stopped` policy brings the stack back if Docker is enabled.
- **Certificates:** handled by the `certbot` service. Nginx reloads every six
  hours. Force a renewal check with
  `docker compose ... exec certbot certbot renew --dry-run`.
- **Mail testing:** open `http://127.0.0.1:<LHS_MAILPIT_UI_PORT>` from the host
  (or use an SSH tunnel). Mailpit is not a production mail deliverer.
- **Backup:** `sudo deploy/backup.sh` (requires the stack to be running). It
  prints the archive path and writes
  `${LHS_DATA_DIR}/backups/livehousestage-<UTC>.tar.gz` with mode `600`.
  The archive contains `db.sql`, `config/env`, `config/livekit.yaml` and `META`.
  Redis holds cache/rate-limit state and is not backed up. Backgrounds are
  encrypted files baked into the server image, not a runtime upload directory.
- **Restore:** `sudo deploy/restore.sh [--yes] [ARCHIVE]`. Without an archive it
  uses the newest backup. It takes a safety backup, stops the API server,
  restores the dump in one transaction, restarts the server and waits for
  health. It restores **only the database**; `config/env` and
  `config/livekit.yaml` are kept in the archive for manual recovery. `.env`
  authentication secrets must match the PostgreSQL cluster that is running
  (a password change in `.env` does not change an already-initialized database
  role), so do not copy an old `.env` over an existing database volume without
  planning the credentials.
- **Version record:** `${LHS_DATA_DIR}/state/previous-version` is written by
  successful `update.sh` transitions.
- **Logs are rotated** by each service's JSON-file logging limits (10 MiB × 3).

## Limitations and assumptions

- No administrator bootstrap endpoint exists in these artifacts; create the
  first account through the application. No seed users or demo data are added.
- Single-host deployment only. There is no high availability, PgBouncer, object
  storage, or external Redis mode. LiveKit and Mailpit run in the same Compose
  project.
- Local mode uses a self-signed certificate; browsers show a warning. For LAN
  clients, use the LAN IP as `--domain` and ensure `LIVEKIT_NODE_IP` and the
  firewall ports are correct.
- Public certificate issuance and renewal require DNS pointing at this host and
  inbound port 80. Certbot will fail if another process owns port 80. Mode or
  domain changes replace the certificate lineage; switching to a new domain
  requires a fresh issuance and DNS change.
- The initial certificate is requested before the stack starts. If issuance
  fails, bootstrap stops and exits; rerun after fixing DNS/firewall. During a
  mode/domain change the Web container may be left stopped until issuance
  succeeds.
- LiveKit, Mailpit and certbot use the `:latest` image tags because this
  repository was prepared without network access to verify concrete versions.
  Pin digests/tags in `docker-compose.yml` before relying on reproducible
  production upgrades.
- `LHS_ASSET_KEY` must be the original encryption key. Bootstrap validates its
  shape, but cannot verify that it matches the ciphertext; a wrong valid key
  will make backgrounds unreadable. Back up the key.
- `backup.sh` and `restore.sh` require root and a running stack. There is no
  automatic retention/pruning of old archives; schedule that separately.
  Restoring a dump from a different LiveHouseStage schema version may require
  matching application and migration versions.
- No Docker daemon was available in the development environment, so these
  artifacts were validated statically (shell syntax and YAML parsing), not by a
  full image build or end-to-end stack test. Expect to adjust image/package
  availability issues on the first real build.
- The server process runs as the non-root `node` user. The LiveKit container is
  explicitly run as root (`user: "0:0"`) so it can read its rendered config,
  which is kept at mode `0600` because it contains the API secret; the
  Nginx/certbot and database containers use their upstream images' defaults.
  Bootstrap restarts LiveKit after rendering the config so the running process
  picks up changes. HSTS is deliberately not sent because the same Nginx
  template serves self-signed local mode.
- Registry mode assumes the images exist under the documented GHCR names and
  that the registry is reachable. The local build path uses the current
  checkout and requires the full web dependencies plus `content/` assets for the
  Vite build.
- Config changes are applied by re-running bootstrap; bootstrap is idempotent
  for secrets, but it rewrites the public URL fields (`LHS_PUBLIC_URL`,
  `LIVEKIT_URL`) from `LHS_DOMAIN`. Manual overrides of those two values are
  therefore not preserved across bootstrap runs.
