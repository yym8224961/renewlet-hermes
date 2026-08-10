import {
  apiTransactionSchema,
  transactionCreateBodySchema,
  transactionPayloadSchema,
  transactionsListPayloadSchema,
  transactionsListQuerySchema,
  transactionUpdateBodySchema,
  type TransactionCreateBody,
} from "@renewlet/shared/schemas/transactions";
import { requireAuth } from "./auth";
import { newId, nowIso, parseStringArray } from "./db";
import { HttpError, ok, readJson, requestLocale, successJson } from "./http";
import { serverText } from "./server-i18n";
import type { Env, TransactionRow } from "./types";

export const TRANSACTION_COLUMNS = "id, user_id, type, amount, currency, occurred_at, category, merchant, payment_method, subscription_id, note, tags_json, source, source_ref, idempotency_key, created_at, updated_at";

export function toApiTransaction(row: TransactionRow) {
  return apiTransactionSchema.parse({
    id: row.id, type: row.type, amount: row.amount, currency: row.currency,
    occurredAt: row.occurred_at, category: row.category, merchant: row.merchant,
    paymentMethod: row.payment_method, subscriptionId: row.subscription_id, note: row.note,
    tags: parseStringArray(row.tags_json), source: row.source, sourceRef: row.source_ref,
    idempotencyKey: row.idempotency_key, createdAt: row.created_at, updatedAt: row.updated_at,
  });
}

export function encodeTransactionCursor(row: TransactionRow): string {
  return btoa(JSON.stringify([row.occurred_at, row.id]));
}

export function decodeTransactionCursor(value?: string): [string, string] | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(atob(value));
    return Array.isArray(parsed) && parsed.length === 2 && parsed.every((item) => typeof item === "string") ? parsed as [string, string] : null;
  } catch { return null; }
}

export async function ensureOwnedSubscription(env: Env, userId: string, subscriptionId: string | null | undefined) {
  if (!subscriptionId) return;
  const row = await env.DB.prepare("SELECT id FROM subscriptions WHERE user_id = ? AND id = ? LIMIT 1").bind(userId, subscriptionId).first();
  if (!row) throw new HttpError(400, "Invalid subscription", "INVALID_SUBSCRIPTION");
}

export async function getTransactionRow(env: Env, userId: string, id: string): Promise<TransactionRow | null> {
  return await env.DB.prepare(`SELECT ${TRANSACTION_COLUMNS} FROM transactions WHERE user_id = ? AND id = ? LIMIT 1`).bind(userId, id).first<TransactionRow>();
}

export async function readTransactions(request: Request, env: Env): Promise<Response> {
  const auth = await requireAuth(request, env);
  const url = new URL(request.url);
  const query = transactionsListQuerySchema.parse(Object.fromEntries(url.searchParams));
  const cursor = decodeTransactionCursor(query.cursor);
  if (query.cursor && !cursor) throw new HttpError(400, "Invalid cursor", "INVALID_CURSOR");

  const where = ["user_id = ?"];
  const values: unknown[] = [auth.user.id];
  for (const [field, value] of [["type", query.type], ["category", query.category], ["currency", query.currency], ["subscription_id", query.subscriptionId]] as const) {
    if (value) { where.push(`${field} = ?`); values.push(value); }
  }
  if (query.from) { where.push("occurred_at >= ?"); values.push(query.from); }
  if (query.to) { where.push("occurred_at <= ?"); values.push(query.to); }
  if (cursor) { where.push("(occurred_at < ? OR (occurred_at = ? AND id < ?))"); values.push(cursor[0], cursor[0], cursor[1]); }
  const clause = where.join(" AND ");
  const result = await env.DB.prepare(`SELECT ${TRANSACTION_COLUMNS} FROM transactions WHERE ${clause} ORDER BY occurred_at DESC, id DESC LIMIT ?`)
    .bind(...values, query.limit + 1).all<TransactionRow>();
  const rows = result.results.slice(0, query.limit);
  const countWhere = where.filter((part) => !part.startsWith("(occurred_at <"));
  const countValues = cursor ? values.slice(0, -3) : values;
  const count = await env.DB.prepare(`SELECT COUNT(*) AS count FROM transactions WHERE ${countWhere.join(" AND ")}`).bind(...countValues).first<{ count: number }>();
  return successJson(transactionsListPayloadSchema.parse({
    transactions: rows.map(toApiTransaction), nextCursor: result.results.length > query.limit ? encodeTransactionCursor(rows.at(-1)!) : null, total: count?.count ?? 0,
  }));
}

export function toTransactionRow(id: string, userId: string, body: TransactionCreateBody, createdAt: string, updatedAt: string): TransactionRow {
  return {
    id, user_id: userId, type: body.type, amount: body.amount, currency: body.currency,
    occurred_at: body.occurredAt, category: body.category, merchant: body.merchant ?? null,
    payment_method: body.paymentMethod ?? null, subscription_id: body.subscriptionId ?? null,
    note: body.note ?? null, tags_json: JSON.stringify(body.tags), source: body.source,
    source_ref: body.sourceRef ?? null, idempotency_key: body.idempotencyKey ?? null,
    created_at: createdAt, updated_at: updatedAt,
  };
}

export async function createTransaction(request: Request, env: Env): Promise<Response> {
  const auth = await requireAuth(request, env);
  const body = await readJson(request, transactionCreateBodySchema, requestLocale(request));
  await ensureOwnedSubscription(env, auth.user.id, body.subscriptionId);
  if (body.idempotencyKey) {
    const existing = await env.DB.prepare(`SELECT ${TRANSACTION_COLUMNS} FROM transactions WHERE user_id = ? AND source = ? AND idempotency_key = ? LIMIT 1`)
      .bind(auth.user.id, body.source, body.idempotencyKey).first<TransactionRow>();
    if (existing) return successJson(transactionPayloadSchema.parse({ transaction: toApiTransaction(existing) }));
  }
  const timestamp = nowIso();
  const row = toTransactionRow(newId("txn"), auth.user.id, body, timestamp, timestamp);
  await env.DB.prepare(`INSERT INTO transactions (${TRANSACTION_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(row.id, row.user_id, row.type, row.amount, row.currency, row.occurred_at, row.category, row.merchant, row.payment_method, row.subscription_id, row.note, row.tags_json, row.source, row.source_ref, row.idempotency_key, row.created_at, row.updated_at).run();
  return successJson(transactionPayloadSchema.parse({ transaction: toApiTransaction(row) }), { status: 201 });
}

export async function updateTransaction(request: Request, env: Env, id: string): Promise<Response> {
  const locale = requestLocale(request);
  const auth = await requireAuth(request, env);
  const existing = await getTransactionRow(env, auth.user.id, id);
  if (!existing) throw new HttpError(404, serverText(locale, "common.notFound"), "NOT_FOUND");
  const patch = await readJson(request, transactionUpdateBodySchema, locale);
  await ensureOwnedSubscription(env, auth.user.id, patch.subscriptionId);
  const body = transactionCreateBodySchema.parse({
    type: existing.type, amount: existing.amount, currency: existing.currency, occurredAt: existing.occurred_at,
    category: existing.category, merchant: existing.merchant, paymentMethod: existing.payment_method,
    subscriptionId: existing.subscription_id, note: existing.note, tags: parseStringArray(existing.tags_json),
    source: existing.source, sourceRef: existing.source_ref, idempotencyKey: existing.idempotency_key, ...patch,
  });
  const row = toTransactionRow(existing.id, auth.user.id, body, existing.created_at, nowIso());
  await env.DB.prepare(`UPDATE transactions SET type=?, amount=?, currency=?, occurred_at=?, category=?, merchant=?, payment_method=?, subscription_id=?, note=?, tags_json=?, source=?, source_ref=?, idempotency_key=?, updated_at=? WHERE user_id=? AND id=?`)
    .bind(row.type, row.amount, row.currency, row.occurred_at, row.category, row.merchant, row.payment_method, row.subscription_id, row.note, row.tags_json, row.source, row.source_ref, row.idempotency_key, row.updated_at, auth.user.id, id).run();
  return successJson(transactionPayloadSchema.parse({ transaction: toApiTransaction(row) }));
}

export async function deleteTransaction(request: Request, env: Env, id: string): Promise<Response> {
  const auth = await requireAuth(request, env);
  const result = await env.DB.prepare("DELETE FROM transactions WHERE user_id = ? AND id = ?").bind(auth.user.id, id).run();
  if ((result.meta.changes ?? 0) === 0) throw new HttpError(404, "Transaction not found", "NOT_FOUND");
  return ok();
}
