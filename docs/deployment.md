# Deployment

Renewlet has two runtime families and three deployment variants. Pick one before creating resources or copying secrets.

## Choose a runtime

| Runtime | Best for | Persistent data | Release model |
| --- | --- | --- | --- |
| Docker release image | A stable single-host install on a VPS, NAS, or home server. | PocketBase SQLite, uploads, and migrations under `/pb_data`. | Official `v*` tags publish Docker Hub and GHCR images. |
| Docker from source | This repository's Hermes integration, a fork, or local changes. | PocketBase SQLite and uploads in a Docker volume. | Build the checked-out commit with the repository Dockerfile. |
| Cloudflare Workers | A managed edge deployment. | D1 for records, R2 for private uploaded assets, and Queues for icon refresh work. | Deploy Button targets upstream; forks use self-managed GitHub Actions or Wrangler. |

## Before you deploy

### Every runtime

1. Choose the public URL and keep it stable. Docker uses it for password-reset and notification links; Cloudflare derives runtime links from the Worker/custom-domain request and does not provide the Docker password-reset mail path.
2. Decide how you will back up the data plane before creating the first account.
3. Open `/setup` after the first successful deploy and create the first administrator.
4. Confirm the public URL and sign-in flow before creating a Hermes credential. Store `RENEWLET_HERMES_TOKEN` only in the local Hermes environment.

### Docker only

Set `APP_URL` to the public HTTPS URL. Generate and preserve a `PB_ENCRYPTION_KEY` containing exactly 32 ASCII characters; changing it can make existing encrypted PocketBase settings unreadable. Set `CRON_SECRET` only when an external scheduler will call `/api/cron/notifications`; the built-in per-minute scheduler is enabled by default.

Docker data and uploaded files live under `/pb_data`. Back up the `.env`, compose file, and that directory or named volume before upgrades.

### Cloudflare only

Use the [Cloudflare Workers guide](cloudflare-workers-deploy.md) to choose the upstream Deploy Button, self-managed GitHub Actions, or Wrangler path. The Actions path requires you to create a D1 database, an R2 bucket, and five repository secrets; Wrangler supplies the same identifiers through the local shell, while the Deploy Button wizard manages its generated repository. The template expects the D1 database name `renewlet`; the CI config generator replaces the database ID, not that name. Cloudflare does not use `PB_ENCRYPTION_KEY` or `CRON_SECRET`. Its notification work is driven by a one-minute Worker Cron Trigger, and there is no external `/api/cron/notifications` deployment variable.

The project does not provide an automatic D1/R2 infrastructure backup or restore command. Enable an account-level export or backup process that you control, and verify that an export can be restored to separate resources before making schema changes.

## Guides

- [Docker deployment](docker-deploy.md) covers the official image, source builds, storage, upgrades, backups, reverse proxies, upstream proxies, and the trusted head-script boundary.
- [Cloudflare Workers deployment](cloudflare-workers-deploy.md) covers the upstream Deploy Button, fork/self-managed GitHub Actions, Wrangler, D1 migrations, R2, Queues, and rollback limits.
- [Hermes integration](hermes-integration.md) documents credential scopes and the actual-transaction boundary.

## Data portability

Renewlet Export v1 and the built-in application backup cover subscriptions, settings, custom configuration, exchange-rate snapshots, and selected uploaded assets; missing or oversized assets are reported in the export manifest. They do not include Hermes actual transactions, sessions, MFA/passkeys, access tokens, notification history, or provider credentials. Keep actual transactions separately and recreate `rlh_` credentials after moving or restoring to another instance/runtime; there is currently no transaction import endpoint.

`pb_data` is a PocketBase/SQLite data plane and cannot be mounted directly into Cloudflare D1/R2. A Docker → Cloudflare move must use the supported export/import scope plus a separate plan for actual transactions and credentials; do not delete the source data until the target has been verified.

## Forks and release images

The checked-in `Release Publish` workflow gates Docker image and GitHub Release publication to `zhiyingzzhou/renewlet`. A tag in `yym8224961/renewlet-hermes` or another fork does not publish an official image through that workflow.

Use the source-build Docker path for fork-specific changes. If you need a pullable image, configure a separate registry workflow and change `RENEWLET_IMAGE` in the deployment `.env` to that image.

The checked-in Cloudflare workflow is independent. A fork without secrets runs checks and a build only; all five Cloudflare secrets are required before it can migrate remote D1, ensure Queues, and deploy a Worker.

## Upgrade and rollback rules

For Docker, back up the data, `.env`, and the compose file before every upgrade. Keep `PB_ENCRYPTION_KEY`, `APP_URL`, and notification credentials unchanged unless you have a migration plan. Do not delete the Docker data volume as part of a routine update.

For Cloudflare, verify a provider-level D1/R2 recovery plan first. The workflow order is check/build → apply forward-only D1 migrations → ensure Queues → deploy Worker. These operations are not one transaction: a migration can succeed while Queue creation or Worker deployment fails. Re-run the same commit after fixing the failed step. A Worker version rollback does not undo an applied D1 schema, R2 objects, or queued/dead-letter messages, and this repository has no automatic schema rollback script. Only roll back to code known to remain compatible with the current schema.

## Verify after deployment

- `GET /api/app/health` returns HTTP 200. This is a liveness check and does not read D1 or PocketBase data.
- `GET /api/app/ready` returns HTTP 200 when the runtime can reach its database (`DB` on Cloudflare or PocketBase on Docker). Treat a failure here as a data-plane/configuration problem, not as proof that the application code is unavailable.
- On a fresh instance, `/setup` opens. For Cloudflare, after the first administrator is created, set `SETUP_ENABLED=false` in the Wrangler vars and redeploy when your operational policy requires closing the route. Docker's compose templates do not pass that variable by default; do not assume adding it to `.env` changes an existing container unless you explicitly wire it into the compose file.
- A test notification uses the intended channel and the user's configured time zone.
- A Hermes credential can read the minimal subscription candidates and can record one explicitly reported transaction with an idempotency key.
- Retrying that write with the same idempotency key returns the existing transaction instead of creating a duplicate.
