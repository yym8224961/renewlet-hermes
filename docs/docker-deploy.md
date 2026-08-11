# Docker deployment

This guide covers the two Docker paths in the repository:

1. the official release image, downloaded with `deploy/docker-deploy.sh`;
2. a local source build, which is the path for this repository's Hermes changes and other forks.

Both paths run the Go/PocketBase server and React static assets in one container. The application data lives under `/pb_data`.

The bootstrap path requires Docker with Compose v2, `curl` or `wget`, and either a working `openssl` or readable `/dev/urandom` plus `od` for secret generation. The versioned ZIP example below also needs `unzip`. Official multi-architecture release images target Linux `amd64` and `arm64`; a fork or another platform needs a source build or its own image.

## Pick the image source

| Image source | Use it when | Compose entry point |
| --- | --- | --- |
| Docker Hub or GHCR release | You want an official upstream release. | Source template `deploy/docker-compose.yml`; the bootstrap installs it as `./docker-compose.yml`. |
| This checkout | You need Hermes or another fork-specific change. | Root `docker-compose.yml` with `build:` |

The official release workflow publishes images only from `zhiyingzzhou/renewlet`. The `renewlet-hermes` fork does not publish an image through that workflow. A release image from the upstream namespace may not contain fork-only code.

The root `docker-compose.ghcr.yml` is an upstream-image convenience file, not a source or Hermes build. It hard-codes `ghcr.io/zhiyingzzhou/renewlet:latest` and does not read `RENEWLET_IMAGE`; edit its `image:` field if you deliberately use that file and need a fixed tag.

The installed release compose file bind-mounts `./data:/pb_data`; the root source compose (and the GHCR convenience file) uses a named volume. Do not switch compose files during an upgrade and expect Docker to find the same data. Follow the backup/restore procedure and migrate the data deliberately if you change layouts.

## Official release image

### 1. Prepare a deployment directory

The bootstrap script downloads the release compose file and environment template, creates a bind-mounted `data/` directory, and generates missing secrets. The `raw.githubusercontent.com/.../main` URL is a convenient quick-start path; pin the release bundle or versioned deploy files when you need the bootstrap code and compose template to be reproducible.

```bash
mkdir -p renewlet
cd renewlet
curl -fsSL https://raw.githubusercontent.com/zhiyingzzhou/renewlet/main/deploy/docker-deploy.sh -o docker-deploy.sh
bash docker-deploy.sh
```

The script keeps an existing `docker-compose.yml`, `.env`, and non-empty secrets. It rejects an existing `PB_ENCRYPTION_KEY` whose length is not 32 characters instead of replacing it.

The script prepares files but does not start the container. It accepts `RENEWLET_RAW_BASE`, `RENEWLET_COMPOSE_FILE`, `RENEWLET_ENV_FILE`, and `RENEWLET_DATA_DIR` for controlled automation. `RENEWLET_DATA_DIR` only creates/chmods a directory; the downloaded compose file still mounts `./data:/pb_data` unless you edit that compose file. If you override the compose or env filename, pass the same files explicitly to later commands, for example `docker compose -f "$RENEWLET_COMPOSE_FILE" --env-file "$RENEWLET_ENV_FILE" up -d`.

### 2. Pin the image

Edit `.env` before the first pull when you want a pinned image. The current repository version is `0.2.96`; a future release should use its own tag.

```env
RENEWLET_IMAGE="zhiyingzzhou/renewlet:0.2.96"
```

Use GHCR when Docker Hub is unavailable:

```env
RENEWLET_IMAGE="ghcr.io/zhiyingzzhou/renewlet:0.2.96"
```

This `.env` value applies to the installed release compose file. The root `docker-compose.ghcr.yml` does not read it.

For a fully reproducible upstream install, download the matching versioned Release ZIP, which contains the compose file, environment template, and deploy script together. A script fetched from `main` can change independently of a pinned image tag.

For the current `0.2.96` release, the bundle is [`renewlet-docker-v0.2.96.zip`](https://github.com/zhiyingzzhou/renewlet/releases/download/v0.2.96/renewlet-docker-v0.2.96.zip). If you fetch versioned files separately, set `RENEWLET_RAW_BASE=https://raw.githubusercontent.com/zhiyingzzhou/renewlet/v0.2.96/deploy` before running the script; otherwise a missing file can still fall back to the default `main` source.

To use the versioned bundle, run the script from its extracted directory. Copying `env.example` first makes the script keep the versioned template instead of downloading a fallback from `main`:

```bash
curl -fLO https://github.com/zhiyingzzhou/renewlet/releases/download/v0.2.96/renewlet-docker-v0.2.96.zip
unzip renewlet-docker-v0.2.96.zip
cd renewlet-docker-v0.2.96
cp env.example .env
RENEWLET_RAW_BASE=https://raw.githubusercontent.com/zhiyingzzhou/renewlet/v0.2.96/deploy bash docker-deploy.sh
```

### 3. Start and initialize

```bash
docker compose pull
docker compose up -d
docker compose ps
```

The first start has a healthcheck grace period. Wait for `docker compose ps` to report the container as healthy before treating a short-lived `curl` failure as a deployment error.

Open `http://localhost:3000/setup`, or replace the host and port with the address exposed by your reverse proxy. Create the first administrator before configuring notifications or Hermes.

Check the server without opening the UI:

```bash
curl -fsS http://127.0.0.1:3000/api/app/health
curl -fsS http://127.0.0.1:3000/api/app/ready
```

`health` is a liveness probe; `ready` is the probe that checks the PocketBase data plane. Both can fail briefly during the first container start.

### 4. Upgrade an image deployment

Stop the service before copying SQLite data. Back up the actual compose file and `.env` as well as the data; these files contain secrets, so restrict the archives to the deployment operator and encrypt or store them privately. Keep `PB_ENCRYPTION_KEY` unchanged.

```bash
set -euo pipefail
backup_date="$(date +%F)"
data_backup="renewlet-data-${backup_date}.tgz"
config_backup="renewlet-config-${backup_date}.tgz"
docker compose stop
docker compose run --rm --entrypoint tar web -C /pb_data -czf - . > "$data_backup"
tar -czf "$config_backup" .env docker-compose.yml
chmod 600 "$data_backup" "$config_backup"
tar -tzf "$data_backup" >/dev/null
tar -tzf "$config_backup" >/dev/null
docker compose pull
docker compose up -d
curl -fsS http://127.0.0.1:3000/api/app/health
curl -fsS http://127.0.0.1:3000/api/app/ready
docker compose logs --tail=100 web
```

If you use `docker-compose.ghcr.yml` or a custom `-f` file, archive that actual file and pass the same `-f`/`--env-file` options to the backup and upgrade commands.

The current official Linux release layout also supports the in-app system update entry. Older image layouts need one ordinary `docker compose pull && docker compose up -d` before that entry can replace the binary. Do not use that page update control for a fork or source build: its release feed is the upstream `zhiyingzzhou/renewlet` feed and can replace a fork binary with upstream code. Upgrade fork/source deployments with the source checkout procedure below.

The page updater's binary and rollback files live in the container's writable layer, not in `/pb_data`; they are not a substitute for backing up `.env`, the compose file, and application data, and they may disappear when the container is recreated. The default `restart: unless-stopped` policy is what brings the process back after an in-place binary replacement; a custom compose file without that policy needs a manual start.

To restore an official release backup, keep the original `data/` directory untouched. Extract the archive into an isolated deployment directory, copy the protected configuration, and run a temporary compose project on a loopback port with notifications disabled:

```bash
set -euo pipefail
recovery_archive="renewlet-data-YYYY-MM-DD.tgz"
recovery_dir="renewlet-release-recovery-$(date +%Y%m%d%H%M%S)"
mkdir -p "$recovery_dir/data"
tar -xzf "$recovery_archive" -C "$recovery_dir/data"
cp .env docker-compose.yml "$recovery_dir/"
(
  cd "$recovery_dir"
  PORT=127.0.0.1:3001 NOTIFICATION_SCHEDULER_ENABLED=false \
    docker compose -p renewlet-release-recovery up -d
  PORT=127.0.0.1:3001 docker compose -p renewlet-release-recovery ps
)
curl -fsS http://127.0.0.1:3001/api/app/ready
(
  cd "$recovery_dir"
  PORT=127.0.0.1:3001 docker compose -p renewlet-release-recovery down
)
```

Use the actual compose file and matching release image from the protected config when your deployment does not use the default release layout. After validating the isolated instance, stop it before deciding whether to replace the original deployment directory.

## Build this repository

Use this path for `yym8224961/renewlet-hermes`, a private fork, or any change that is not in the official image.

### 1. Check out the source

```bash
git clone https://github.com/yym8224961/renewlet-hermes.git
cd renewlet-hermes
cp .env.example .env
```

### 2. Set the runtime values

Edit `.env` and set the public URL and persistent encryption key. Add the cron bearer secret only if an external scheduler will call the notification endpoint:

```env
APP_URL="https://renewlet.example.com"
PB_ENCRYPTION_KEY="<32 ASCII characters>"
# Only set this when an external scheduler owns notification dispatch.
CRON_SECRET="<external cron bearer secret>"
```

Generate values without placing them in a command-line argument:

```bash
openssl rand -hex 16
openssl rand -base64 32
```

Keep the original `PB_ENCRYPTION_KEY` for the lifetime of the data. `CRON_SECRET` is only needed when an external scheduler calls `/api/cron/notifications`; the built-in scheduler remains enabled by default.

### 3. Build and start

The root compose file builds `Dockerfile` and stores the database in the named volume `renewlet-pb-data` (with the Compose project prefix).

```bash
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:3000/api/app/health
curl -fsS http://127.0.0.1:3000/api/app/ready
```

The first build can take several minutes because it installs the pnpm workspace and Go dependencies. Wait for `docker compose ps` to report the container as healthy before treating a short-lived probe failure as a deployment error. Subsequent builds reuse Docker layers.

### 4. Upgrade a source deployment

Back up the named volume and `.env` first, then update the checkout and rebuild:

```bash
set -euo pipefail
backup_date="$(date +%F)"
data_backup="renewlet-pb-data-${backup_date}.tgz"
config_backup="renewlet-source-config-${backup_date}.tgz"
docker compose stop
docker compose run --rm --entrypoint tar web -C /pb_data -czf - . > "$data_backup"
tar -czf "$config_backup" .env docker-compose.yml
chmod 600 "$data_backup" "$config_backup"
tar -tzf "$data_backup" >/dev/null
tar -tzf "$config_backup" >/dev/null
git pull --ff-only
docker compose up -d --build
curl -fsS http://127.0.0.1:3000/api/app/health
curl -fsS http://127.0.0.1:3000/api/app/ready
docker compose logs --tail=100 web
```

The backup command reads the same `/pb_data` volume mounted by the service. Do not extract over the current non-empty volume. Restore into a newly named volume, validate it with a temporary container, and only then point the normal compose project at it. Restore the protected `.env` and a compatible compose/source version alongside it:

```bash
set -euo pipefail
recovery_archive="renewlet-pb-data-YYYY-MM-DD.tgz"
recovery_volume="renewlet-pb-data-recovery-$(date +%Y%m%d%H%M%S)"
docker volume create "$recovery_volume"
docker run --rm \
  -v "$recovery_volume:/pb_data" \
  -v "$PWD/$recovery_archive:/backup.tgz:ro" \
  alpine:3.24 sh -c 'tar -C /pb_data -xzf /backup.tgz'

docker compose build web
recovery_image="$(docker compose images -q web)"
docker run --rm -d --name renewlet-recovery \
  --env-file .env \
  -e NOTIFICATION_SCHEDULER_ENABLED=false \
  -p 127.0.0.1:3001:3000 \
  -v "$recovery_volume:/pb_data" \
  "$recovery_image"
docker logs --tail=100 renewlet-recovery
curl -fsS http://127.0.0.1:3001/api/app/ready
docker stop renewlet-recovery
```

Promoting the verified volume is an explicit cutover. Stop the normal service, create an operator-owned `recovery-volume.compose.yml`, and substitute the volume name printed above:

```yaml
volumes:
  renewlet-pb-data:
    external: true
    name: renewlet-pb-data-recovery-YYYYMMDDHHMMSS
```

Then start with both compose files and recheck `ready` before changing the reverse proxy:

```bash
docker compose stop
docker compose -f docker-compose.yml -f recovery-volume.compose.yml up -d --force-recreate
curl -fsS http://127.0.0.1:3000/api/app/ready
```

The original named volume remains intact. Keep it until the recovery deployment has been validated and backed up again.

Do not run `docker compose down -v` during a routine upgrade. The `-v` option removes the named data volume.

## Environment reference

The templates are the source of truth: [.env.example](../.env.example) for a source build and [deploy/env.example](../deploy/env.example) for the release bundle.

| Variable | Behavior |
| --- | --- |
| `PORT` | Compose host-port publish expression mapped to the container's fixed port `3000` (for example `3000` or `127.0.0.1:3000`). |
| `APP_URL` | Public URL used in links sent by the server. Use the HTTPS URL behind a proxy. |
| `PB_ENCRYPTION_KEY` | Exactly 32 ASCII characters for encrypted PocketBase settings. Never rotate it casually. |
| `CRON_SECRET` | Bearer secret for external notification cron requests. |
| `RENEWLET_IMAGE` | Image used by the release compose file. It has no effect on the source-build compose file. |
| `TZ` | Container log and local runtime time zone. User reminder times use each user's own time zone. |
| `GOMEMLIMIT` / `MEM_LIMIT` | Go soft memory limit and Docker container limit. The templates default to `128MiB` and `256m`. |
| `RENEWLET_DEMO_MODE` | Fixed demo account mode. Leave `false` for a real deployment. |
| `NOTIFICATION_SCHEDULER_ENABLED` | Built-in per-minute notification scheduler. Keep `true` unless an external scheduler owns the job. |
| `BACKUPS_CRON` / `BACKUPS_CRON_MAX_KEEP` | Optional PocketBase backup schedule and retention count. Test restores separately. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_TLS` | Optional SMTP settings used by PocketBase password-reset mail and the server's SMTP notification fallback. |

Changing a variable from a non-empty value to an empty value does not necessarily clear an existing PocketBase setting. Explicitly remove or replace the setting in the PocketBase admin/configuration flow when disabling SMTP or scheduled backups. Use either the built-in notification scheduler or an external cron caller, not both, to avoid duplicate work.

The bundled compose files pass only the SMTP variables listed above. Settings such as `SMTP_REPLY_TO`, `SMTP_SECURE`, or `SMTP_AUTH_METHOD` require a deliberately customized compose `environment` entry and are not silently assumed to work from `.env` alone.

### Upstream proxy

Docker/Go uses the standard proxy variables for server-side HTTP(S) calls to notification providers, AI providers, GitHub release checks, icon indexes, WebDAV, and S3-compatible storage:

```env
HTTP_PROXY="http://host.docker.internal:7890"
HTTPS_PROXY="http://host.docker.internal:7890"
NO_PROXY="localhost,127.0.0.1,.local"
```

The lowercase forms `http_proxy`, `https_proxy`, and `no_proxy` are accepted too. `localhost` inside the container means the container itself. `host.docker.internal` is provided by Docker Desktop and some compatible runtimes; on a Linux Docker Engine host, use the host gateway address or add an explicit `host-gateway` mapping. These variables affect requests from the running Go container; they do not configure the Docker daemon or BuildKit, so image pulls and source-build dependency downloads need the host's Docker proxy configuration separately. Recreate the container after changing proxy values:

```bash
docker compose up -d --force-recreate
```

These variables affect server-side requests. They do not proxy browser-loaded images, SMTP transport, or Cloudflare Worker requests.

### Custom head script

Renewlet leaves the SPA `<head>` unchanged unless `RENEWLET_CUSTOM_HEAD_SCRIPT` is set. The value must contain one external script tag with a `src` and no inline content:

```env
RENEWLET_CUSTOM_HEAD_SCRIPT='<script defer src="https://cdn.example.com/widget.js" data-host-url="https://api.example.com/widget"></script>'
```

The script runs in the same page as Renewlet. It cannot read the HttpOnly session cookie, but a same-origin script can read the CSRF cookie and send credentialed requests. The parser accepts one absolute `http`/`https` `src` and no inline content; use HTTPS in production. A `data-host-url` origin can expand the page's CSP `connect-src`, so treat the value as a high-trust boundary and use a script you self-host and control. Docker reads this variable at runtime; use `docker compose up -d --force-recreate` after changing it so the new environment reaches the container.

## Reverse proxy

Keep the container on a private host port and terminate TLS at Caddy, Nginx, Traefik, or your platform proxy. Set `APP_URL` to the public HTTPS origin, preserve or overwrite `Host`, `X-Forwarded-Host`, and `X-Forwarded-Proto: https`, and strip client-supplied forwarding headers before adding trusted values. The application is rooted at `/`; use a dedicated host or a proxy configuration that has been tested end to end before placing it under a subpath. You can bind the host port to loopback with `PORT="127.0.0.1:3000"`; the bootstrap script's printed URL does not understand that host-IP form, so verify the real proxy URL yourself. Expose only the proxy to the internet. The application itself continues to listen on port `3000` inside the container.

For Nginx or a similar proxy, allow at least a 32 MB request body for the AI subscription-recognition upload, disable response buffering for `/api/app/ai/subscriptions/recognize/stream`, and use a read timeout of at least 120 seconds. The provider request timeout is about 90 seconds; default 1 MB body limits or buffered SSE responses can look like application failures.

## Hermes after deployment

1. Open **Settings → Hermes integration**.
2. Create a credential; current Hermes credentials contain both transaction scopes and each route enforces the one it needs.
3. Store the one-time plaintext credential as `RENEWLET_HERMES_TOKEN` in the local Hermes environment.
4. Use [Hermes integration](hermes-integration.md) to test a read, then record an explicitly reported transaction.

The server fixes `source=hermes`, requires an idempotency key for writes, and never treats a future subscription renewal as an actual transaction.

## Troubleshooting

```bash
docker compose ps
docker compose logs --tail=200 web
curl -i http://127.0.0.1:3000/api/app/health
curl -i http://127.0.0.1:3000/api/app/ready
```

- A port error means another process owns `PORT`; change `PORT` in `.env` and recreate the service.
- `health` can be 200 while `ready` fails; the latter points to a PocketBase volume, permissions, or database startup problem.
- An encryption error means the running container received a different or malformed `PB_ENCRYPTION_KEY`; restore the original 32-character value.
- A notification or AI request timeout usually points to outbound network access or proxy configuration. Test the same upstream from the host and then check the container's proxy address.
- A missing Hermes route means the container is running an upstream image instead of the source build containing this repository's integration.
- Replace every troubleshooting `127.0.0.1:3000` URL with the actual host port or public `APP_URL` when `PORT` has been changed or a reverse proxy is in front.
