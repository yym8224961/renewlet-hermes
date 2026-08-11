# Renewlet

<p align="center">
  <img src="./apps/web/public/logo.svg" alt="Renewlet" width="320">
</p>

<p align="center">
  <a href="README.zh-CN.md">简体中文</a> · <a href="README.md">English</a>
</p>

<p align="center">
  <img alt="Self-hosted" src="https://img.shields.io/badge/self--hosted-0f172a?style=flat-square">
  <img alt="React" src="https://img.shields.io/badge/React-19-149eca?style=flat-square">
  <img alt="Go and PocketBase" src="https://img.shields.io/badge/Go%20%2B%20PocketBase-00a884?style=flat-square">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-ready-2496ed?style=flat-square">
  <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare%20Workers-ready-f38020?style=flat-square">
  <img alt="Mobile web" src="https://img.shields.io/badge/mobile%20web-ready-2563eb?style=flat-square">
  <img alt="MIT License" src="https://img.shields.io/badge/license-MIT-111827?style=flat-square">
</p>

Renewlet is a self-hosted subscription ledger. It tracks recurring commitments, sends renewal reminders, and keeps actual transactions in the same account for comparison.

This repository also carries the Hermes ledger integration. Hermes can read and write actual transactions through a dedicated, scoped credential. A subscription becoming due does not create a transaction by itself.

## Choose a deployment

| Path | Use it when | Data plane | Guide |
| --- | --- | --- | --- |
| Docker release image | You want the official stable release with the fewest moving parts. | PocketBase + SQLite in `/pb_data` | [Docker deployment](docs/docker-deploy.md) |
| Docker from source | You need the Hermes changes in this repository, a fork, or a custom build. | PocketBase + SQLite in a Docker volume | [Docker deployment](docs/docker-deploy.md#build-this-repository) |
| Cloudflare Workers | You want managed edge hosting with D1, R2, Cron, and Queues. | D1 + R2 + Workers | [Cloudflare deployment](docs/cloudflare-workers-deploy.md) |

The official release workflow publishes `zhiyingzzhou/renewlet` and `ghcr.io/zhiyingzzhou/renewlet` only from the upstream repository. A fork does not receive those images from this workflow. Build this repository from source or configure your own release workflow when you need fork-specific code such as Hermes.

## Demo

Try the live demo at <https://demo.renewlet.cc/>.

```text
demo@renewlet.local / renewlet-demo
```

The demo resets on a schedule. Keep real personal data and credentials out of it.

<p align="center">
  <img src="./docs/screenshots/renewlet-dashboard-en.png" alt="Renewlet dashboard showing monthly spend, upcoming renewals, and spending distribution" width="100%">
</p>

## What Renewlet tracks

- Subscription records with billing cycles, statuses, tags, websites, notes, logos, categories, and payment methods.
- Reminder jobs based on each user's IANA time zone, local notification time, reminder days, repeat reminders, delivery history, and failed-send retries.
- Notifications through Telegram, Notifyx, Webhook, WeCom Bot, DingTalk Bot, SMTP email, Bark, ServerChan, Discord, and PushPlus.
- Account security with authenticator codes, one-time recovery codes, and passkey sign-in.
- Monthly ledger comparing subscription commitments with actual transactions, daily calendar spending, and 12-month income/expense/refund statistics.
- Monthly and yearly cost normalization, budget usage, category charts, payment-method charts, and inactive-subscription savings.
- AI recognition for bill screenshots, notes, CSV/TSV, and pasted table text; drafts are reviewed before import.
- Global private ICS feed and per-subscription calendar feeds.
- Public subscription status pages with per-subscription visibility and optional price display.
- Dedicated [Hermes integration](docs/hermes-integration.md) for actual transactions plus owner-scoped subscription creation, updates, and confirmed deletion.
- Import and export Renewlet data, plus Wallos file imports.
- Uploaded logos, image URLs, built-in icon sources, and favicon fallback suggestions.
- Docker deployment with React, Go/PocketBase, SQLite, and static assets in one container.
- Cloudflare Workers deployment with React static assets, Worker API, D1, R2, and Cron Triggers.
- Mobile web views for subscriptions, filters, statistics, calendar, and settings.

## Hermes ledger

The [Hermes integration](docs/hermes-integration.md) provides a narrow transaction API:

- credentials start with `rlh_` and carry the fixed `transactions:read` and `transactions:write` scopes; each route enforces the scope it needs;
- every Hermes-created transaction includes an idempotency key and has `source=hermes` on the server;
- Hermes can query a minimal subscription candidate list to link a charge, but it cannot change subscriptions;
- renewal dates and projected costs remain separate from money that has actually moved.

Create the credential in **Settings → Hermes integration** after the deployment is running. Keep `RENEWLET_HERMES_TOKEN` in the local Hermes environment; do not paste it into chat or a gateway message.

The application Export v1 does not include Hermes actual transactions or credentials; see the [deployment data-portability note](docs/deployment.md#data-portability) before moving an instance.

## Development

The repository expects Node.js `>=24.19.0`, pnpm `11.20.0`, and Go `1.26.5` for the Docker server tests.

```bash
git clone https://github.com/yym8224961/renewlet-hermes.git
cd renewlet-hermes
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` starts the Vite client. Start the Docker/PocketBase backend separately (or run the Docker server from `apps/docker-server`) before using API-backed screens.

Open the Vite client at the URL printed by the dev server. Useful checks:

```bash
pnpm check:file-lines
pnpm check:deploy
pnpm typecheck
pnpm --filter @renewlet/client test:run
pnpm --dir apps/docker-server test
```

Build the source Docker image and run it locally:

```bash
cp .env.example .env
docker compose up -d --build
```

The Cloudflare local path uses D1 migrations and Wrangler:

```bash
pnpm dev:cloudflare
```

## Deployment configuration

Start with [the deployment index](docs/deployment.md), then use the runtime-specific guide. The complete Docker template lives in [.env.example](.env.example); the release-image template lives in [deploy/env.example](deploy/env.example).

### Docker variables

These values belong to the Docker/PocketBase runtime:

| Variable | Use |
| --- | --- |
| `APP_URL` | Public HTTPS URL used in password-reset and notification links. |
| `PB_ENCRYPTION_KEY` | Exactly 32 ASCII characters. Keep the original value when data already exists. |
| `CRON_SECRET` | Bearer secret for an external call to `/api/cron/notifications`. |
| `RENEWLET_IMAGE` | Release image selected by the release Docker Compose file. It does not affect the source-build compose file. |
| `RENEWLET_CUSTOM_HEAD_SCRIPT` | Optional trusted external script tag injected into the SPA head. |
| `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` | Optional Docker/Go upstream proxy settings. Lowercase `http_proxy`, `https_proxy`, and `no_proxy` also work. |

`RENEWLET_CUSTOM_HEAD_SCRIPT` runs in the Renewlet page and can send same-origin credentialed requests. Use a script you control, or leave the variable empty. In a Cloudflare build it is a build-time Vite value, not a Worker runtime variable; see the [Cloudflare guide](docs/cloudflare-workers-deploy.md#configuration-and-safety).

### Cloudflare variables

Self-managed GitHub Actions deployments use the five repository secrets documented in the [Cloudflare guide](docs/cloudflare-workers-deploy.md#3-add-github-actions-secrets): `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `WORKER_NAME`, `D1_DATABASE_ID`, and `R2_BUCKET_NAME`. Deploy Button uses the wizard-generated config and Wrangler uses local shell values. Cloudflare does not use the Docker-only `PB_ENCRYPTION_KEY`, `CRON_SECRET`, or `/api/cron/notifications`; its notification scheduler is a one-minute Worker Cron Trigger.

## Documentation

- [Deployment index](docs/deployment.md)
- [Docker deployment](docs/docker-deploy.md)
- [Cloudflare Workers deployment](docs/cloudflare-workers-deploy.md)
- [Hermes integration](docs/hermes-integration.md)
- [Contributing guide](CONTRIBUTING.md)

## Contributing

Open an issue before a large change. Include the user problem, the affected runtime, and the checks you ran. Documentation fixes and focused pull requests are welcome.

## License

Renewlet is released under the [MIT License](LICENSE).

## Release image examples

Choose exactly one of the following lines in your `.env`; Docker Hub and GHCR are alternatives, not two settings. Both examples remain here because the release workflow updates each registry reference when it prepares a stable release. The current repository version is `0.2.96`:

```env
RENEWLET_IMAGE="zhiyingzzhou/renewlet:0.2.96"
RENEWLET_IMAGE="ghcr.io/zhiyingzzhou/renewlet:0.2.96"
```
