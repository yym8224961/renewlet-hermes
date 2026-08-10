# Hermes integration

Renewlet exposes a dedicated Hermes transaction boundary. The former generic, read-only Public API and its OpenAPI document have been removed.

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
- Scopes are fixed to `transactions:read` and `transactions:write`.
- Hermes cannot access login sessions, settings, user management, or modify subscriptions.
- Hermes may query a minimal, read-only list of subscription candidates solely to link a reported charge. The response excludes notes, tags, URLs, and other subscription details.
- Every Hermes-created transaction requires an idempotency key.
- The server fixes `source` to `hermes`; callers cannot impersonate bank/import sources.
- Subscription renewal never creates a transaction.

## Routes used by the skill

```text
GET    /api/hermes/v1/subscriptions?query={name}&limit={1..50}
GET    /api/hermes/v1/transactions
POST   /api/hermes/v1/transactions
PATCH  /api/hermes/v1/transactions/{id}
DELETE /api/hermes/v1/transactions/{id}
```

The subscription candidate route requires `transactions:read` and returns only `id`, `name`, `price`, `currency`, `paymentMethod`, `nextBillingDate`, and `status`. It cannot create, update, renew, or delete a subscription.

These routes are an implementation boundary for the bundled skill, not a general-purpose OpenAPI product surface.
