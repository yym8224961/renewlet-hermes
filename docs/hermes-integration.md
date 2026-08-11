# Hermes integration

Renewlet exposes a dedicated Hermes ledger boundary for actual transactions and a deliberately small subscription write interface. The former generic Public API and its OpenAPI document have been removed.

## Install the skill

```bash
hermes skills install yym8224961/renewlet-hermes/skills/renewlet-ledger
hermes config migrate
```

Installed skills become active in new sessions. Use `--now` during installation only when intentionally invalidating the current prompt cache.

In Renewlet, open **Settings → Hermes integration**, create a credential, and complete the secure environment-variable prompt for `RENEWLET_HERMES_TOKEN` locally. Do not send the token through WeChat, Telegram, or another messaging gateway.

The skill asks for the non-secret Renewlet deployment URL and default currency through Hermes skill config. It does not require editing `config.yaml` manually.

## Security boundary

- Hermes credentials start with `rlh_`; legacy `rlt_` Public API tokens cannot access these routes.
- Scopes are fixed to `transactions:read`, `transactions:write`, `subscriptions:read`, and `subscriptions:write`.
- Deploying this version upgrades existing `rlh_` credential records in place. Token hashes and the user's saved plaintext token remain valid; a new credential is not required.
- Hermes cannot access login sessions, settings, user management, public-page options, subscription logos, reminders, cost sharing, or extension metadata.
- Hermes may query a minimal list of subscription candidates. The response excludes notes, tags, URLs, and other private subscription details.
- Subscription writes are always owner-scoped and expose only the name, price, currency, billing fields, category, status, payment method, dates, auto-renew choice, notes, and tags.
- Every Hermes-created transaction requires an idempotency key.
- The server fixes `source` to `hermes`; callers cannot impersonate bank/import sources.
- Creating, updating, or renewing a subscription never creates an actual transaction.
- The bundled skill must show a subscription target and wait for explicit confirmation before deletion.

## Routes used by the skill

```text
GET    /api/hermes/v1/subscriptions?query={name}&limit={1..50}
POST   /api/hermes/v1/subscriptions
PATCH  /api/hermes/v1/subscriptions/{id}
DELETE /api/hermes/v1/subscriptions/{id}
GET    /api/hermes/v1/transactions
POST   /api/hermes/v1/transactions
PATCH  /api/hermes/v1/transactions/{id}
DELETE /api/hermes/v1/transactions/{id}
```

The subscription candidate route requires `subscriptions:read` and returns only `id`, `name`, `price`, `currency`, `paymentMethod`, `nextBillingDate`, and `status`. Create, update, and delete require `subscriptions:write`.

Example create body:

```json
{
  "name": "Fastmail",
  "price": "159",
  "currency": "USD",
  "billingCycle": "annual",
  "category": "developer_tools",
  "nextBillingDate": "2027-08-11",
  "autoRenew": false,
  "tags": []
}
```

`status`, `autoRenew`, and `tags` have safe defaults. Dates use `YYYY-MM-DD`; transaction occurrence time remains an ISO 8601 instant. Fields not present in this contract are rejected rather than silently accepted.

These routes are an implementation boundary for the bundled skill, not a general-purpose OpenAPI product surface.
