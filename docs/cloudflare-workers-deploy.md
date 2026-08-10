# Cloudflare Workers deployment

Renewlet runs on Cloudflare with Workers Static Assets, D1, R2, a one-minute Cron Trigger, and two Queues for the built-in icon-index refresh. The Worker serves both the API and the React application.

## Choose the deployment path

| Path | Repository used | Best for |
| --- | --- | --- |
| Cloudflare Deploy Button | `zhiyingzzhou/renewlet` | A new upstream installation with Cloudflare Builds managing the generated repository. |
| GitHub Actions | Your fork, including `yym8224961/renewlet-hermes` | A deployment that must contain fork-specific code and lets you manage secrets yourself. |
| Wrangler CLI | A local checkout | Operators who want to create resources and deploy from a terminal. |

The Deploy Button points to the upstream repository. It does not deploy the Hermes fork. Use the GitHub Actions or Wrangler path for the code in this repository. The upstream `Release Publish` workflow's production Cloudflare job is also limited to stable tags in `zhiyingzzhou/renewlet`, uses the protected `production-cloudflare` GitHub Environment, and reads that environment's secrets; a fork must use the self-managed path below with repository secrets.

## Deploy Button: upstream installation

<a href="https://deploy.workers.cloudflare.com/?url=https://github.com/zhiyingzzhou/renewlet"><img src="https://deploy.workers.cloudflare.com/button" alt="Deploy to Cloudflare"></a>

1. Click the button and authorize Cloudflare to create the generated GitHub repository.
2. Finish the Cloudflare wizard and keep the generated `pnpm deploy` command.
3. Open the URL shown by the wizard:

```text
https://<worker-name>.<workers-dev-subdomain>.workers.dev/setup
```

The generated repository's deploy command uses its `wrangler.jsonc`, applies the D1 migrations, ensures the configured Queues, and deploys the Worker. It does not include the Hermes fork.

### Upgrade a Deploy Button installation

Cloudflare Builds connects the Worker to a generated GitHub repository. Update that repository instead of clicking the Deploy Button again; a second click can create a separate Worker, D1 database, and R2 bucket.

1. In Cloudflare, open the Worker and go to **Settings → Builds**.
2. Open the connected generated repository.
3. On the branch Cloudflare Builds actually watches (usually `main`), run **Actions → Sync Renewlet Upstream → Run workflow**.
4. Let Cloudflare Builds deploy the resulting commit.

The sync workflow is manual and always fetches `zhiyingzzhou/renewlet` upstream; it will not turn the generated repository into the Hermes fork. It restores the upstream application tree, then preserves the generated repository's Worker name, D1/R2 identifiers, Queue names, and user variables. It also preserves the entire `.github/workflows` directory. Therefore:

- hand-edited application, documentation, or configuration files outside the preserved Wrangler fields and workflows can be overwritten;
- upstream workflow changes do not automatically enter an older generated repository;
- back up local changes before running the sync, and do not use this generated repository as a place for permanent fork-only code.
- a branch protection rule that rejects the bot's ordinary commit/push can stop the sync; resolve that repository policy before retrying.

Older generated repositories may not contain this workflow. Add `.github/workflows/sync-renewlet-upstream.yml` once by copying the current [workflow file](https://raw.githubusercontent.com/zhiyingzzhou/renewlet/main/.github/workflows/sync-renewlet-upstream.yml), then enable Actions with read/write workflow permissions.

If the wizard reports `Failed to get repository contents`, stop repeated retries. A temporary GitHub or Cloudflare egress limit is common; try a different network later or use the GitHub Actions or Wrangler path.

## GitHub Actions: fork or self-managed deployment

The checked-in workflow is `.github/workflows/cloudflare-worker.yml`. It runs Cloudflare checks and a build on `dev`/`main` pushes and on `workflow_dispatch`. In a fork, missing secrets cause a safe build-only run; remote D1 migration, Queue creation, and Worker deployment happen only after all five required secrets exist. In the upstream repository, the job skips `main` and is kept for `dev` testing; stable production is gated by the `Release Publish` workflow on a stable `v*` tag and the `production-cloudflare` approval environment. Release candidates run checks/build only and do not deploy production.

Its concurrency guard is per Git ref, not per Cloudflare Worker or database. Do not point two active branches at the same production D1/R2/Queues, because they can migrate and deploy concurrently.

### 1. Create Cloudflare resources

Create these resources in the Cloudflare account that will host the Worker:

- a D1 database named `renewlet`. The checked-in template and config generator preserve `database_name` and replace only the database ID;
- an R2 bucket, conventionally named `renewlet-assets` (the bucket name can be supplied through `R2_BUCKET_NAME`);
- no Queues by hand. The workflow reads the names from `wrangler.jsonc` and creates both queues with `pnpm cloudflare:queues:ensure`.

The binding names are part of the application contract:

| Binding | Product | Purpose |
| --- | --- | --- |
| `DB` | D1 | Users, sessions, subscriptions, transactions, settings, and notification jobs |
| `ASSETS` | Workers Static Assets | React files and built-in icon seed indexes |
| `ASSETS_BUCKET` | R2 | Private uploads and generated icon-index objects |
| `MEDIA_ICON_INDEX_REFRESH_QUEUE` | Queue producer | Background icon-index refresh jobs |

The template queue names and consumer limits are the default operational identity:

| Resource | Template name | Behavior |
| --- | --- | --- |
| Producer/consumer queue | `renewlet-media-icon-index-refresh` | One message per batch, one consumer at a time, five-second batch timeout, up to five retries. |
| Dead-letter queue | `renewlet-media-icon-index-refresh-dlq` | Receives transient network, rate-limit, provider 5xx, timeout, or platform-write failures after the retry limit; invalid messages and permanent 404/schema/no-icon failures are recorded as failed and acknowledged instead. The project has no built-in replay command. |

Copy the D1 database ID, R2 bucket name, and Cloudflare account ID. Do not rename the `DB`, `ASSETS`, `ASSETS_BUCKET`, or queue bindings to match personal resource names.

If an existing deployment changes a queue name, old messages and dead-letter messages remain in the old Cloudflare resources. Treat queue renames as a deliberate migration with a drain/retention plan.

### 2. Create the API token

Create an account-scoped Cloudflare API token with:

- `Edit Cloudflare Workers`;
- `Account → D1 → Edit`;
- `Account → Queues → Edit`.

Limit the account and zone resources to the deployment where possible. The CLI command that creates an R2 bucket additionally needs the least account-scoped R2 permission shown by the current Cloudflare UI. If deployment reports an R2 binding permission error, add only that missing R2 permission and retry.

Save the token once as `CLOUDFLARE_API_TOKEN`; Cloudflare displays it only at creation time.

### 3. Add GitHub Actions secrets

In the repository, open **Settings → Secrets and variables → Actions** and add:

| Secret | Value |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | The account API token above. |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID. |
| `WORKER_NAME` | The Worker name, such as `renewlet-hermes`. |
| `D1_DATABASE_ID` | The target D1 database ID. |
| `R2_BUCKET_NAME` | The target R2 bucket name. |

The workflow generates the ignored `wrangler.generated.jsonc` from these values. The committed `wrangler.jsonc` keeps a placeholder D1 ID so the repository never contains a real account or database identifier.

### 4. Run the workflow

1. Open **Actions → Cloudflare Worker**.
2. Choose **Run workflow** and select the branch to deploy.
3. Wait for the checks, build, migration, Queue ensure, and deploy steps.

When all five secrets are present, the workflow performs these operations in order:

```text
check:cloudflare
build:cloudflare
generate wrangler.generated.jsonc
apply remote D1 migrations
ensure the producer and dead-letter Queues
wrangler deploy
```

The sequence is not atomic. A migration can succeed while Queue creation or Worker deployment fails. An older Worker may continue serving while the new D1 schema is already active, so review migration compatibility before production and keep the old code able to read the migrated schema during the failure window. Fix the failing permission or resource, then rerun the same commit; do not delete or reset the D1 migration history. Rerunning does not undo a migration that already succeeded. During an icon refresh, the new R2 object is written before the D1 active pointer changes, so a failed refresh leaves the previous active index visible.

Open the deployed Worker at:

```text
https://<WORKER_NAME>.<workers-dev-subdomain>.workers.dev/setup
```

After the first administrator is created, set `SETUP_ENABLED` to `false` in the deployment configuration and deploy again if the setup route should be closed. For the fork Actions path, change the `vars` entry in the committed `wrangler.jsonc`, commit it, and rerun the workflow. For a Deploy Button generated repository, change that repository's `wrangler.jsonc`; the sync workflow preserves its vars. For Wrangler, change the template, rerun `pnpm cloudflare:config:ci`, and deploy the regenerated config with the explicit `--config` shown below. Bind a custom domain or route from the Cloudflare dashboard after the first successful deployment.

Verify the two public probes separately:

```bash
curl -fsS https://<WORKER_NAME>.<workers-dev-subdomain>.workers.dev/api/app/health
curl -fsS https://<WORKER_NAME>.<workers-dev-subdomain>.workers.dev/api/app/ready
```

`health` is a liveness response and does not read D1. `ready` performs `SELECT 1` through the `DB` binding, so it is the useful first check for a wrong account, database ID, or unavailable D1.

## Wrangler CLI

Use the CLI when you want to manage resources from a local checkout. Install dependencies and authenticate first:

```bash
pnpm install --frozen-lockfile
pnpm exec wrangler login
pnpm exec wrangler d1 create renewlet
pnpm exec wrangler r2 bucket create renewlet-assets
```

The D1 command must create the database with the template name `renewlet`; otherwise edit the template and the config generator together before deploying. Creating the R2 bucket from the CLI may require an R2 account permission on the token.

Export the real deployment values in the shell that runs Wrangler:

```bash
export CLOUDFLARE_API_TOKEN="..."
export CLOUDFLARE_ACCOUNT_ID="..."
export WORKER_NAME="renewlet-hermes"
export D1_DATABASE_ID="..."
export R2_BUCKET_NAME="renewlet-assets"
export CI_WRANGLER_CONFIG="wrangler.generated.jsonc"
```

Generate the tenant-specific config, validate the build, migrate D1, ensure Queues, and deploy:

```bash
pnpm cloudflare:config:ci
pnpm check:cloudflare
pnpm build:cloudflare
pnpm exec wrangler d1 migrations apply DB --remote --config "$CI_WRANGLER_CONFIG"
pnpm cloudflare:queues:ensure
pnpm exec wrangler deploy --config "$CI_WRANGLER_CONFIG"
```

Do not replace these explicit commands with `pnpm deploy` after generating `wrangler.generated.jsonc`. The root `pnpm deploy` script intentionally uses the default `wrangler.jsonc` and is for a Deploy Button repository whose wizard has already written real resource identifiers. The deployment scripts use the `DB`, `ASSETS`, and `ASSETS_BUCKET` binding names from the generated config; do not substitute personal resource names for those binding names.

## Configuration and safety

| Name | Type | Default or requirement |
| --- | --- | --- |
| `SETUP_ENABLED` | Worker variable | `true`; set it to `false` after initial setup when the setup route should be closed. |
| `SESSION_TTL_DAYS` | Optional Worker variable | Positive integer; defaults to 30 days. Add it explicitly to your `wrangler.jsonc`/generated repository vars; it is not one of the five required secrets. |
| `VITE_RENEWLET_RUNTIME` | Build variable | `cloudflare`; `build:cloudflare` sets it for the client build. |
| `RENEWLET_VERSION`, `RENEWLET_COMMIT`, `RENEWLET_BUILD_TIME` | Generated Worker vars | CI injects release or fork build metadata; do not commit real values to the template. |
| `RENEWLET_CUSTOM_HEAD_SCRIPT` | Build-time Vite value | Optional trusted external script tag. It is not a Worker runtime variable. The checked-in workflow does not inject it; provide it through Cloudflare Builds or an explicitly customized workflow, then rebuild. |

`PB_ENCRYPTION_KEY`, `CRON_SECRET`, `APP_URL`, and Docker proxy variables belong to the Docker/PocketBase runtime. They are not required Cloudflare secrets. Cloudflare's `* * * * *` Cron Trigger is a platform tick; user-local time windows, retries, and idempotency are controlled by D1 `notification_jobs`. There is no Cloudflare deployment variable for the Docker `/api/cron/notifications` route. SMTP, AI, and notification-provider settings are configured after login in the application's Settings; use the account's notification SMTP configuration with a submission port such as 465, 587, or 2525, not port 25. Docker `SMTP_*` environment variables are not a Cloudflare secret path, and Cloudflare password-reset mail is not supported by this Worker runtime.

Keep Cloudflare API tokens, D1 IDs, and R2 names in GitHub Secrets or a local ignored environment. The repository does not configure provider-level D1/R2 backup, versioning, or restore; available export/retention features depend on the Cloudflare account and plan. Use an account-level export or backup process that you control, and verify a restore to separate resources before schema or data operations. A normal Worker rollback does not roll back D1 schema, R2 objects, Queue messages, or the dead-letter queue; a complete data rollback requires separately handling the D1/R2/Queue data plane and deploying code compatible with the recovered state.

Hermes credentials are created inside the deployed application. They begin with `rlh_` and contain the fixed `transactions:read` and `transactions:write` scopes; each route enforces the scope it needs, and the credential can operate only on the owning user's transactions. See [Hermes integration](hermes-integration.md) for the API boundary.

The built-in Renewlet Export v1 and Cloudflare/Docker application backups cover subscriptions, settings, custom configuration, exchange-rate snapshots, and selected uploaded assets; missing or oversized assets are reported in the export manifest. They do not include Hermes actual transactions, sessions, MFA/passkeys, access tokens, notification history, or provider credentials. Keep a separate record of actual transactions and recreate `rlh_` credentials after moving or restoring to another instance/runtime; this repository currently has no transaction import endpoint. `pb_data` from a Docker deployment cannot be mounted directly into D1/R2.

## Update and rollback limits

Update a fork to the desired commit, then run **Cloudflare Worker**. The workflow applies all pending forward-only migrations before the new Worker version becomes active. If the repository has no Cloudflare secrets, the run checks and builds without touching remote resources.

Use a separate branch and a separate Worker, D1, R2, and (ideally) Queue names for testing. Do not only change `WORKER_NAME` while reusing production D1/R2. If a deploy fails after a migration, rerun the same commit after fixing the failed step. Code rollback changes only the Worker version; D1 migrations are forward-only (some may rebuild or replace tables) and have no project rollback script, and R2/Queue state remains as-is. A full rollback therefore needs separately verified D1/R2/Queue recovery plus compatible code.

Cloudflare does not support the Docker page's in-place binary update/restart flow. Upgrade a Worker through Cloudflare Builds, GitHub Actions, or Wrangler; the in-app system-update control is not a deployment mechanism for this runtime.

## Common failures

### The workflow says that a secret is missing

Add all five secrets with exact names. A build-only run is expected when any one is absent; it does not generate a remote config, migrate D1, create Queues, or deploy a Worker.

### The D1 database name or resource does not match

The generator replaces the D1 ID and R2 bucket name but keeps the D1 database name `renewlet`. Create the D1 database with that name, or update the template and generator together. Make sure the ID and bucket belong to the same Cloudflare account as the token.

### The calendar route reports `no such table: calendar_feeds`

The Worker version advanced before remote migrations finished. Run the workflow again, or run the migration command from the Wrangler section against the same generated config. Do not manually edit the migration history.

### Queue creation fails

Check that the API token includes `Account → Queues → Edit` and is scoped to the account containing the Worker. The helper checks existing queues before creating them, so a second run is safe after the permission is corrected. Only transient failures that exhaust five retries land in `renewlet-media-icon-index-refresh-dlq`; inspect or replay them manually from Cloudflare because the project has no DLQ replay command.

### ServerChan returns HTTP 429

ServerChan rate-limits the source IP that reaches its API. Stop repeated tests, wait for the limit window to expire, or switch to SMTP, Telegram, Bark, or Webhook. The Worker egress IP is outside your local network.

### The Deploy Button cannot read the repository

For `Failed to get repository contents`, stop repeated retries. A temporary GitHub or Cloudflare egress limit is common; try a different network later or use the fork/CLI path.

### The Worker name already exists

Changing `WORKER_NAME` deploys a new Worker entry; it is not an in-place rename. Existing custom domains/routes and Cloudflare Builds connections do not move automatically. Confirm whether you intend to reuse the existing Worker before changing the secret.
