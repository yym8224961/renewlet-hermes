---
name: renewlet-ledger
description: Record, review, correct, and delete Renewlet transactions
version: 0.1.0
author: Renewlet Hermes
metadata:
  hermes:
    tags: [personal-finance, bookkeeping, renewlet]
    category: personal-finance
    requires_toolsets: [terminal]
    config:
      - key: renewlet.base_url
        description: Base URL of the user's Renewlet deployment
        prompt: Renewlet URL, for example https://renewlet.example.com
      - key: renewlet.currency
        description: Default currency for new transactions
        default: CNY
        prompt: Default ISO 4217 currency code
required_environment_variables:
  - name: RENEWLET_HERMES_TOKEN
    prompt: Renewlet Hermes credential
    help: Create it in Renewlet Settings under Hermes integration. It starts with rlh_.
    required_for: transaction read and write access
---

# Renewlet Ledger

## When to Use

Use this skill when the user says they spent, received, earned, paid, refunded, or wants to inspect or correct an actual transaction. This is an actual-money ledger. A subscription renewal is future/committed money and must never create a transaction unless the user explicitly reports that the payment happened.

## Setup

The resolved `renewlet.base_url` skill setting is the API base URL. The secret is available as `RENEWLET_HERMES_TOKEN`. Never print, echo, log, or place the token in a command argument. The client script reads it from the environment.

Client path:

```text
$HERMES_HOME/skills/renewlet-ledger/scripts/renewlet_ledger.py
```

## Procedure

1. Extract the actual transaction facts: `type`, non-negative decimal `amount`, three-letter currency, occurrence time, category, optional merchant/payment method/note/tags/subscription link.
2. Default `type` to `expense` only when the user's wording clearly describes a payment. Use `refund` for money returned from an earlier purchase and `income` for other money received.
3. Use the configured `renewlet.currency` when currency is omitted. Do not guess an amount, merchant, or subscription link. If the user names a subscription, query the minimal subscription candidate route first. Use its ID only when there is one exact, unambiguous match; otherwise ask the user which subscription they mean.
4. Convert relative time in the user's locale/time zone to an ISO 8601 instant. If no time is stated, use the message time.
5. Create one stable idempotency key per source message, preferably `gateway:<platform>:<message-id>`. If no message ID exists, generate one UUID once and reuse it for every retry of the same write.
6. Run the client with `python3`, passing the resolved base URL through `--base-url`. Example:

```bash
python3 "$HERMES_HOME/skills/renewlet-ledger/scripts/renewlet_ledger.py" \
  --base-url "https://renewlet.example.com" add \
  --type expense --amount 28.50 --currency CNY \
  --occurred-at "2026-08-10T12:30:00+08:00" --category "餐饮" \
  --merchant "便利店" --idempotency-key "gateway:weixin:MESSAGE_ID"
```

7. Treat an HTTP success containing an existing transaction as a successful idempotent retry, not a second record.
8. Reply with a compact confirmation containing type, amount/currency, merchant or category, and occurrence time. Never expose the credential or raw authorization headers.

## Other Operations

Find subscription candidates before recording a named subscription charge:

```bash
python3 "$HERMES_HOME/skills/renewlet-ledger/scripts/renewlet_ledger.py" --base-url "BASE_URL" subscriptions --query "Netflix"
```

This lookup is read-only and returns only the fields needed to identify and link an actual charge. It must not be used to infer that a renewal was paid.

List recent transactions:

```bash
python3 "$HERMES_HOME/skills/renewlet-ledger/scripts/renewlet_ledger.py" --base-url "BASE_URL" list --limit 20
```

Correct fields using a strict JSON patch:

```bash
python3 "$HERMES_HOME/skills/renewlet-ledger/scripts/renewlet_ledger.py" --base-url "BASE_URL" update TRANSACTION_ID --data '{"category":"交通"}'
```

Delete only after the user clearly identifies the record and confirms deletion:

```bash
python3 "$HERMES_HOME/skills/renewlet-ledger/scripts/renewlet_ledger.py" --base-url "BASE_URL" delete TRANSACTION_ID --confirm
```

## Images and Receipts

Extract visible facts first. If the amount, direction, or timestamp is uncertain, ask a short clarification before writing. Store useful receipt context in `note` or `tags`; do not store full OCR dumps or sensitive card/account numbers.

## Pitfalls

- Never create a transaction merely because a subscription became due or Renewlet advanced its renewal date.
- Never use the removed generic OpenAPI/Public API paths. All calls go to `/api/hermes/v1/transactions` and the minimal read-only `/api/hermes/v1/subscriptions` candidate route.
- Never select the first fuzzy subscription match. Link only a unique exact match or a subscription the user explicitly disambiguates.
- Never silently convert currencies or turn refunds into negative expenses. Amounts remain non-negative strings and direction lives in `type`.
- Never control `source`; the server always records Hermes writes as `hermes`.
- A 401/403 means the credential is missing, revoked, or lacks scope. Tell the user to create a new Hermes credential in Renewlet Settings; do not ask them to paste it into chat.

## Verification

After a write, require a parsed success response with `data.transaction.id`. For corrections, verify the returned fields match the requested patch. For deletion, require `{"data":{}}` before reporting success.
