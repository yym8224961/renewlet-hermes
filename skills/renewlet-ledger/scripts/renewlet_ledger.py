#!/usr/bin/env python3
"""Small dependency-free client for Renewlet's Hermes-only ledger API."""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request


def request(base_url: str, method: str, path: str, body: dict | None = None) -> dict:
    token = os.environ.get("RENEWLET_HERMES_TOKEN", "").strip()
    if not token.startswith("rlh_"):
        raise RuntimeError("RENEWLET_HERMES_TOKEN is missing or invalid")
    data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    target = f"{base_url.rstrip('/')}{path}"
    req = urllib.request.Request(target, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        raw = error.read().decode("utf-8", errors="replace")
        try:
            detail = json.loads(raw)
        except json.JSONDecodeError:
            detail = {"error": {"message": raw or error.reason}}
        raise RuntimeError(f"Renewlet HTTP {error.code}: {json.dumps(detail, ensure_ascii=False)}") from None
    if not isinstance(payload, dict) or "data" not in payload:
        raise RuntimeError("Renewlet returned an invalid response")
    return payload


def add_command(subparsers: argparse._SubParsersAction) -> None:
    parser = subparsers.add_parser("add", help="record an actual transaction")
    parser.add_argument("--type", choices=("expense", "income", "refund"), required=True)
    parser.add_argument("--amount", required=True)
    parser.add_argument("--currency", required=True)
    parser.add_argument("--occurred-at", required=True)
    parser.add_argument("--category", required=True)
    parser.add_argument("--merchant")
    parser.add_argument("--payment-method")
    parser.add_argument("--subscription-id")
    parser.add_argument("--note")
    parser.add_argument("--tag", action="append", default=[])
    parser.add_argument("--source-ref")
    parser.add_argument("--idempotency-key", required=True)


def subscription_add_command(subparsers: argparse._SubParsersAction) -> None:
    parser = subparsers.add_parser("subscription-add", help="create a subscription commitment")
    parser.add_argument("--name", required=True)
    parser.add_argument("--price", required=True)
    parser.add_argument("--currency", required=True)
    parser.add_argument("--billing-cycle", choices=("weekly", "monthly", "quarterly", "semi-annual", "annual", "custom", "one-time"), required=True)
    parser.add_argument("--custom-days", type=int)
    parser.add_argument("--custom-cycle-unit", choices=("day", "week", "month", "year"))
    parser.add_argument("--one-time-term-count", type=int)
    parser.add_argument("--one-time-term-unit", choices=("day", "week", "month", "year"))
    parser.add_argument("--category", required=True)
    parser.add_argument("--status", choices=("trial", "active", "expired", "paused", "cancelled"), default="active")
    parser.add_argument("--payment-method")
    parser.add_argument("--start-date")
    parser.add_argument("--next-billing-date", required=True)
    parser.add_argument("--auto-renew", action="store_true")
    parser.add_argument("--notes")
    parser.add_argument("--tag", action="append", default=[])


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", required=True)
    subparsers = parser.add_subparsers(dest="command", required=True)
    add_command(subparsers)
    subscription_add_command(subparsers)
    listing = subparsers.add_parser("list", help="list recent transactions")
    listing.add_argument("--limit", type=int, default=20)
    listing.add_argument("--type", choices=("expense", "income", "refund"))
    listing.add_argument("--category")
    listing.add_argument("--currency")
    subscriptions = subparsers.add_parser("subscriptions", help="find subscription candidates for a charge")
    subscriptions.add_argument("--query")
    subscriptions.add_argument("--limit", type=int, default=20)
    update = subparsers.add_parser("update", help="correct a transaction")
    update.add_argument("transaction_id")
    update.add_argument("--data", required=True, help="strict JSON patch")
    delete = subparsers.add_parser("delete", help="delete a transaction")
    delete.add_argument("transaction_id")
    delete.add_argument("--confirm", action="store_true")
    subscription_update = subparsers.add_parser("subscription-update", help="update a subscription commitment")
    subscription_update.add_argument("subscription_id")
    subscription_update.add_argument("--data", required=True, help="strict JSON patch")
    subscription_delete = subparsers.add_parser("subscription-delete", help="delete a subscription commitment")
    subscription_delete.add_argument("subscription_id")
    subscription_delete.add_argument("--confirm", action="store_true")
    return parser


def main() -> int:
    args = build_parser().parse_args()
    if args.command == "add":
        body = {
            "type": args.type,
            "amount": args.amount,
            "currency": args.currency.upper(),
            "occurredAt": args.occurred_at,
            "category": args.category,
            "merchant": args.merchant,
            "paymentMethod": args.payment_method,
            "subscriptionId": args.subscription_id,
            "note": args.note,
            "tags": args.tag,
            "sourceRef": args.source_ref,
            "idempotencyKey": args.idempotency_key,
        }
        result = request(args.base_url, "POST", "/api/hermes/v1/transactions", body)
    elif args.command == "subscription-add":
        body = {
            key: value for key, value in {
                "name": args.name,
                "price": args.price,
                "currency": args.currency.upper(),
                "billingCycle": args.billing_cycle,
                "customDays": args.custom_days,
                "customCycleUnit": args.custom_cycle_unit,
                "oneTimeTermCount": args.one_time_term_count,
                "oneTimeTermUnit": args.one_time_term_unit,
                "category": args.category,
                "status": args.status,
                "paymentMethod": args.payment_method,
                "startDate": args.start_date,
                "nextBillingDate": args.next_billing_date,
                "autoRenew": args.auto_renew,
                "notes": args.notes,
                "tags": args.tag,
            }.items() if value is not None
        }
        result = request(args.base_url, "POST", "/api/hermes/v1/subscriptions", body)
    elif args.command == "list":
        query = {key: value for key, value in {
            "limit": args.limit, "type": args.type, "category": args.category, "currency": args.currency,
        }.items() if value is not None}
        result = request(args.base_url, "GET", f"/api/hermes/v1/transactions?{urllib.parse.urlencode(query)}")
    elif args.command == "subscriptions":
        query = {key: value for key, value in {
            "query": args.query, "limit": args.limit,
        }.items() if value is not None}
        result = request(args.base_url, "GET", f"/api/hermes/v1/subscriptions?{urllib.parse.urlencode(query)}")
    elif args.command in ("update", "subscription-update"):
        patch = json.loads(args.data)
        if not isinstance(patch, dict) or not patch:
            raise RuntimeError("--data must be a non-empty JSON object")
        if args.command == "update":
            record_id = urllib.parse.quote(args.transaction_id, safe="")
            result = request(args.base_url, "PATCH", f"/api/hermes/v1/transactions/{record_id}", patch)
        else:
            record_id = urllib.parse.quote(args.subscription_id, safe="")
            result = request(args.base_url, "PATCH", f"/api/hermes/v1/subscriptions/{record_id}", patch)
    elif args.command == "delete":
        if not args.confirm:
            raise RuntimeError("deletion requires --confirm")
        transaction_id = urllib.parse.quote(args.transaction_id, safe="")
        result = request(args.base_url, "DELETE", f"/api/hermes/v1/transactions/{transaction_id}")
    else:
        if not args.confirm:
            raise RuntimeError("subscription deletion requires --confirm")
        subscription_id = urllib.parse.quote(args.subscription_id, safe="")
        result = request(args.base_url, "DELETE", f"/api/hermes/v1/subscriptions/{subscription_id}")
    print(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (RuntimeError, json.JSONDecodeError) as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(1) from None
