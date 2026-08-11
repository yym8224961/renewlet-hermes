---
name: renewlet-ledger
description: Record actual cashflow and safely create, update, or delete Renewlet subscriptions
version: 0.2.0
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
    required_for: transaction and subscription ledger access
---

# Renewlet Ledger

## When to Use

Use this skill when the user says they spent, received, earned, paid, refunded, wants to inspect or correct an actual transaction, or asks to add, change, pause, cancel, or delete a subscription. Keep two facts separate: a subscription is a future/committed cost, while a transaction is actual money. Creating or renewing a subscription must never create a transaction unless the user explicitly reports that the payment happened.

## Setup

The resolved `renewlet.base_url` skill setting is the API base URL. The secret is available as `RENEWLET_HERMES_TOKEN`. Never print, echo, log, or place the token in a command argument. The client script reads it from the environment.

Client path:

```text
$HERMES_HOME/skills/renewlet-ledger/scripts/renewlet_ledger.py
```

## Actual Transaction Procedure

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

## Subscription Operations

Before creating a subscription, require an explicit name, non-negative price, ISO 4217 currency, billing cycle, category, and next billing date. Do not guess a date, price, currency, cycle, or category. For `one-time`, also require a real start date; include a term count/unit only when the purchase represents a fixed service period rather than a permanent buyout.

Create a subscription commitment:

```bash
python3 "$HERMES_HOME/skills/renewlet-ledger/scripts/renewlet_ledger.py" \
  --base-url "BASE_URL" subscription-add \
  --name "Fastmail" --price 159 --currency USD \
  --billing-cycle annual --category developer_tools \
  --next-billing-date 2027-08-11
```

Creating the subscription only changes the subscription ledger. It does not claim that a payment happened and does not add an actual transaction.

For an update, first query `subscriptions` and resolve one exact target. Then send only the fields the user asked to change:

```bash
python3 "$HERMES_HOME/skills/renewlet-ledger/scripts/renewlet_ledger.py" \
  --base-url "BASE_URL" subscription-update SUBSCRIPTION_ID \
  --data '{"price":"199","nextBillingDate":"2027-08-11"}'
```

For deletion, first query and show the exact subscription name, price/currency, billing cycle, and next billing date. Wait for a new, explicit user confirmation after showing that target. Only then run:

```bash
python3 "$HERMES_HOME/skills/renewlet-ledger/scripts/renewlet_ledger.py" \
  --base-url "BASE_URL" subscription-delete SUBSCRIPTION_ID --confirm
```

Do not treat “取消续费” as deletion unless the user explicitly asks to delete the record. Prefer an update such as `{"autoRenew":false}` or `{"status":"cancelled"}` that matches the user's wording.

## Images and Receipts

Extract visible facts first. If the amount, direction, or timestamp is uncertain, ask a short clarification before writing. Store useful receipt context in `note` or `tags`; do not store full OCR dumps or sensitive card/account numbers.

## Pitfalls

- Never create a transaction merely because a subscription became due or Renewlet advanced its renewal date.
- Never use the removed generic OpenAPI/Public API paths. All calls go to the dedicated `/api/hermes/v1/transactions` and `/api/hermes/v1/subscriptions` routes.
- Never select the first fuzzy subscription match. Link only a unique exact match or a subscription the user explicitly disambiguates.
- Never silently convert currencies or turn refunds into negative expenses. Amounts remain non-negative strings and direction lives in `type`.
- Never control `source`; the server always records Hermes writes as `hermes`.
- Never expose or modify subscription presentation, reminder, cost-sharing, logo, public-page, or extension fields; they remain under the Renewlet web UI.
- A 401/403 means the credential is missing, revoked, or lacks scope. Existing `rlh_` credentials gain subscription scopes after the server migration; if the deployment is older, tell the user to update Renewlet. Do not ask them to paste the credential into chat.

## Verification

After a transaction write, require a parsed success response with `data.transaction.id`. After a subscription create or update, require `data.subscription.id` and verify the returned fields match the request. For deletion, require `{"data":{}}` before reporting success.
