import {
  HERMES_SCOPES,
  hermesTokenCreatePayloadSchema,
  hermesTokenCreateRequestSchema,
  hermesTokenPlainSchema,
  hermesTokenSchema,
  hermesTokensListPayloadSchema,
  hermesSubscriptionOptionsPayloadSchema,
  hermesSubscriptionOptionsQuerySchema,
  hermesSubscriptionCreateBodySchema,
  hermesSubscriptionPayloadSchema,
  hermesSubscriptionUpdateBodySchema,
  hermesTransactionCreateBodySchema,
  hermesTransactionPayloadSchema,
  hermesTransactionUpdateBodySchema,
  hermesTransactionsListPayloadSchema,
  hermesTransactionsListQuerySchema,
  type HermesScope,
  type HermesToken,
} from "@renewlet/shared/schemas/hermes";
import { transactionCreateBodySchema } from "@renewlet/shared/schemas/transactions";
import { requireAuth } from "./auth";
import { randomToken, sha256 } from "./crypto";
import { API_TOKEN_COLUMNS_FROM_API_TOKENS, getSubscription, listApiTokenRows, newId, nowIso, parseStringArray, toApiSubscription } from "./db";
import { bearerToken, HttpError, ok, readJson, requestLocale, successJson } from "./http";
import { serverText } from "./server-i18n";
import {
  TRANSACTION_COLUMNS,
  decodeTransactionCursor,
  encodeTransactionCursor,
  ensureOwnedSubscription,
  getTransactionRow,
  toApiTransaction,
  toTransactionRow,
} from "./transactions";
import {
  createSubscriptionForUser,
  deleteSubscriptionForUser,
  parseSubscriptionBodyForStorage,
  stripUndefined,
  updateSubscriptionForUser,
  type SubscriptionBody,
} from "./subscriptions";
import type { ApiTokenRow, Env, TransactionRow } from "./types";

interface HermesSubscriptionOptionRow {
  id: string;
  name: string;
  price: string;
  currency: string;
  payment_method: string | null;
  next_billing_date: string;
  status: string;
}

const TOKEN_PREFIX = "rlh_";
const TOKEN_PREFIX_LENGTH = 12;
const LAST_USED_TOUCH_INTERVAL_MS = 15 * 60 * 1000;

interface HermesAuthRow extends ApiTokenRow { banned: number }
interface HermesAuth { userId: string; scopes: HermesScope[] }

function tokenScopes(row: Pick<ApiTokenRow, "scopes_json">): HermesScope[] {
  try {
    const parsed = JSON.parse(row.scopes_json) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((scope): scope is HermesScope => HERMES_SCOPES.includes(scope as HermesScope));
  } catch { return []; }
}

function toHermesToken(row: ApiTokenRow): HermesToken {
  return hermesTokenSchema.parse({
    id: row.id, name: row.name, tokenPrefix: row.token_prefix, scopes: tokenScopes(row),
    createdAt: row.created_at, lastUsedAt: row.last_used_at,
  });
}

export async function listHermesTokens(request: Request, env: Env): Promise<Response> {
  const auth = await requireAuth(request, env);
  const rows = await listApiTokenRows(env, auth.user.id);
  const tokens = rows.filter((row) => tokenScopes(row).length > 0).map(toHermesToken);
  return noStore(hermesTokensListPayloadSchema.parse({ tokens }));
}

export async function createHermesToken(request: Request, env: Env): Promise<Response> {
  const auth = await requireAuth(request, env);
  const body = await readJson(request, hermesTokenCreateRequestSchema, requestLocale(request));
  const plainToken = hermesTokenPlainSchema.parse(`${TOKEN_PREFIX}${randomToken(32)}`);
  const timestamp = nowIso();
  const row: ApiTokenRow = {
    id: newId("htok"), user_id: auth.user.id, name: body.name,
    token_hash: await sha256(plainToken), token_prefix: plainToken.slice(0, TOKEN_PREFIX_LENGTH),
    scopes_json: JSON.stringify(HERMES_SCOPES), last_used_at: null, created_at: timestamp, updated_at: timestamp,
  };
  await env.DB.prepare(`INSERT INTO api_tokens (id, user_id, name, token_hash, token_prefix, scopes_json, last_used_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`)
    .bind(row.id, row.user_id, row.name, row.token_hash, row.token_prefix, row.scopes_json, row.created_at, row.updated_at).run();
  return noStore(hermesTokenCreatePayloadSchema.parse({ token: toHermesToken(row), plainToken }), { status: 201 });
}

export async function deleteHermesToken(request: Request, env: Env, id: string): Promise<Response> {
  const auth = await requireAuth(request, env);
  const result = await env.DB.prepare("DELETE FROM api_tokens WHERE user_id = ? AND id = ? AND token_prefix LIKE 'rlh_%'").bind(auth.user.id, id).run();
  if ((result.meta.changes ?? 0) === 0) throw new HttpError(404, serverText(requestLocale(request), "common.notFound"), "NOT_FOUND");
  return ok();
}

async function requireHermesScope(request: Request, env: Env, required: HermesScope): Promise<HermesAuth> {
  const locale = requestLocale(request);
  const parsed = hermesTokenPlainSchema.safeParse(bearerToken(request));
  if (!parsed.success) throw new HttpError(401, serverText(locale, "auth.loginRequired"), "HERMES_UNAUTHORIZED");
  const row = await env.DB.prepare(`SELECT ${API_TOKEN_COLUMNS_FROM_API_TOKENS}, users.banned AS banned FROM api_tokens JOIN users ON users.id = api_tokens.user_id WHERE api_tokens.token_hash = ? LIMIT 1`)
    .bind(await sha256(parsed.data)).first<HermesAuthRow>();
  const scopes = row ? tokenScopes(row) : [];
  if (!row || row.banned === 1 || !scopes.includes(required)) {
    throw new HttpError(403, serverText(locale, "auth.loginRequired"), "HERMES_SCOPE_REQUIRED", { required });
  }
  const lastUsed = Date.parse(row.last_used_at ?? "");
  if (Number.isNaN(lastUsed) || Date.now() - lastUsed >= LAST_USED_TOUCH_INTERVAL_MS) {
    const timestamp = nowIso();
    await env.DB.prepare("UPDATE api_tokens SET last_used_at = ?, updated_at = ? WHERE id = ?").bind(timestamp, timestamp, row.id).run();
  }
  return { userId: row.user_id, scopes };
}

export async function hermesListTransactions(request: Request, env: Env): Promise<Response> {
  const auth = await requireHermesScope(request, env, "transactions:read");
  const url = new URL(request.url);
  const query = hermesTransactionsListQuerySchema.parse(Object.fromEntries(url.searchParams));
  const cursor = decodeTransactionCursor(query.cursor);
  if (query.cursor && !cursor) throw new HttpError(400, "Invalid cursor", "INVALID_CURSOR");
  const where = ["user_id = ?"];
  const values: unknown[] = [auth.userId];
  for (const [field, value] of [["type", query.type], ["category", query.category], ["currency", query.currency], ["subscription_id", query.subscriptionId]] as const) {
    if (value) { where.push(`${field} = ?`); values.push(value); }
  }
  if (query.from) { where.push("occurred_at >= ?"); values.push(query.from); }
  if (query.to) { where.push("occurred_at <= ?"); values.push(query.to); }
  const countWhere = where.join(" AND ");
  const countValues = [...values];
  if (cursor) { where.push("(occurred_at < ? OR (occurred_at = ? AND id < ?))"); values.push(cursor[0], cursor[0], cursor[1]); }
  const result = await env.DB.prepare(`SELECT ${TRANSACTION_COLUMNS} FROM transactions WHERE ${where.join(" AND ")} ORDER BY occurred_at DESC, id DESC LIMIT ?`)
    .bind(...values, query.limit + 1).all<TransactionRow>();
  const rows = result.results.slice(0, query.limit);
  const count = await env.DB.prepare(`SELECT COUNT(*) AS count FROM transactions WHERE ${countWhere}`).bind(...countValues).first<{ count: number }>();
  return noStore(hermesTransactionsListPayloadSchema.parse({
    transactions: rows.map(toApiTransaction),
    nextCursor: result.results.length > query.limit ? encodeTransactionCursor(rows.at(-1)!) : null,
    total: count?.count ?? 0,
  }));
}

export async function hermesListSubscriptionOptions(request: Request, env: Env): Promise<Response> {
  const auth = await requireHermesScope(request, env, "subscriptions:read");
  const url = new URL(request.url);
  const query = hermesSubscriptionOptionsQuerySchema.parse(Object.fromEntries(url.searchParams));
  const search = query.query?.trim() ?? "";
  const result = search
    ? await env.DB.prepare(`SELECT id, name, price, currency, payment_method, next_billing_date, status FROM subscriptions WHERE user_id = ? AND name LIKE ? ORDER BY pinned DESC, name ASC, id ASC LIMIT ?`)
      .bind(auth.userId, `%${search}%`, query.limit).all<HermesSubscriptionOptionRow>()
    : await env.DB.prepare(`SELECT id, name, price, currency, payment_method, next_billing_date, status FROM subscriptions WHERE user_id = ? ORDER BY pinned DESC, name ASC, id ASC LIMIT ?`)
      .bind(auth.userId, query.limit).all<HermesSubscriptionOptionRow>();
  return noStore(hermesSubscriptionOptionsPayloadSchema.parse({
    subscriptions: result.results.map((row) => ({
      id: row.id,
      name: row.name,
      price: row.price,
      currency: row.currency,
      paymentMethod: row.payment_method,
      nextBillingDate: row.next_billing_date,
      status: row.status,
    })),
  }));
}

function hermesSubscriptionCreateStorageBody(
  input: ReturnType<typeof hermesSubscriptionCreateBodySchema.parse>,
  locale: ReturnType<typeof requestLocale>,
): SubscriptionBody {
  return parseSubscriptionBodyForStorage({
    ...input,
    logo: null,
    customDays: input.customDays ?? null,
    customCycleUnit: input.customCycleUnit ?? null,
    oneTimeTermCount: input.oneTimeTermCount ?? null,
    oneTimeTermUnit: input.oneTimeTermUnit ?? null,
    pinned: false,
    publicHidden: false,
    paymentMethod: input.paymentMethod ?? null,
    startDate: input.startDate ?? null,
    autoCalculateNextBillingDate: false,
    trialEndDate: null,
    website: null,
    notes: input.notes ?? null,
    reminderDays: -1,
    repeatReminderEnabled: false,
    repeatReminderInterval: "1h",
    repeatReminderWindow: "72h",
    costSharing: null,
    extra: {},
  }, locale);
}

export async function hermesCreateSubscription(request: Request, env: Env): Promise<Response> {
  const auth = await requireHermesScope(request, env, "subscriptions:write");
  const locale = requestLocale(request);
  const input = await readJson(request, hermesSubscriptionCreateBodySchema, locale);
  const row = await createSubscriptionForUser(env, auth.userId, hermesSubscriptionCreateStorageBody(input, locale));
  return noStore(hermesSubscriptionPayloadSchema.parse({ subscription: toApiSubscription(row) }), { status: 201 });
}

export async function hermesUpdateSubscription(request: Request, env: Env, id: string): Promise<Response> {
  const auth = await requireHermesScope(request, env, "subscriptions:write");
  const locale = requestLocale(request);
  const patch = await readJson(request, hermesSubscriptionUpdateBodySchema, locale);
  const existing = await getSubscription(env, auth.userId, id);
  if (!existing) throw new HttpError(404, serverText(locale, "subscription.notFound"), "NOT_FOUND");
  const row = await updateSubscriptionForUser(env, auth.userId, existing, stripUndefined(patch), locale);
  return noStore(hermesSubscriptionPayloadSchema.parse({ subscription: toApiSubscription(row) }));
}

export async function hermesDeleteSubscription(request: Request, env: Env, id: string): Promise<Response> {
  const auth = await requireHermesScope(request, env, "subscriptions:write");
  const locale = requestLocale(request);
  await deleteSubscriptionForUser(env, auth.userId, id, locale);
  const response = ok();
  response.headers.set("cache-control", "no-store");
  return response;
}

export async function hermesCreateTransaction(request: Request, env: Env): Promise<Response> {
  const auth = await requireHermesScope(request, env, "transactions:write");
  const input = await readJson(request, hermesTransactionCreateBodySchema, requestLocale(request));
  const body = transactionCreateBodySchema.parse({ ...input, source: "hermes" });
  await ensureOwnedSubscription(env, auth.userId, body.subscriptionId);
  const existing = await env.DB.prepare(`SELECT ${TRANSACTION_COLUMNS} FROM transactions WHERE user_id = ? AND source = 'hermes' AND idempotency_key = ? LIMIT 1`)
    .bind(auth.userId, body.idempotencyKey).first<TransactionRow>();
  if (existing) return noStore(hermesTransactionPayloadSchema.parse({ transaction: toApiTransaction(existing) }));
  const timestamp = nowIso();
  const row = toTransactionRow(newId("txn"), auth.userId, body, timestamp, timestamp);
  await env.DB.prepare(`INSERT INTO transactions (${TRANSACTION_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(row.id, row.user_id, row.type, row.amount, row.currency, row.occurred_at, row.category, row.merchant, row.payment_method, row.subscription_id, row.note, row.tags_json, row.source, row.source_ref, row.idempotency_key, row.created_at, row.updated_at).run();
  return noStore(hermesTransactionPayloadSchema.parse({ transaction: toApiTransaction(row) }), { status: 201 });
}

export async function hermesUpdateTransaction(request: Request, env: Env, id: string): Promise<Response> {
  const auth = await requireHermesScope(request, env, "transactions:write");
  const patch = await readJson(request, hermesTransactionUpdateBodySchema, requestLocale(request));
  const existing = await getTransactionRow(env, auth.userId, id);
  if (!existing) throw new HttpError(404, "Transaction not found", "NOT_FOUND");
  await ensureOwnedSubscription(env, auth.userId, patch.subscriptionId);
  const body = transactionCreateBodySchema.parse({
    type: existing.type, amount: existing.amount, currency: existing.currency, occurredAt: existing.occurred_at,
    category: existing.category, merchant: existing.merchant, paymentMethod: existing.payment_method,
    subscriptionId: existing.subscription_id, note: existing.note, tags: parseStringArray(existing.tags_json),
    source: "hermes", sourceRef: existing.source_ref, idempotencyKey: existing.idempotency_key, ...patch,
  });
  const row = toTransactionRow(existing.id, auth.userId, body, existing.created_at, nowIso());
  await env.DB.prepare("UPDATE transactions SET type=?, amount=?, currency=?, occurred_at=?, category=?, merchant=?, payment_method=?, subscription_id=?, note=?, tags_json=?, source_ref=?, idempotency_key=?, updated_at=? WHERE user_id=? AND id=?")
    .bind(row.type, row.amount, row.currency, row.occurred_at, row.category, row.merchant, row.payment_method, row.subscription_id, row.note, row.tags_json, row.source_ref, row.idempotency_key, row.updated_at, auth.userId, id).run();
  return noStore(hermesTransactionPayloadSchema.parse({ transaction: toApiTransaction(row) }));
}

export async function hermesDeleteTransaction(request: Request, env: Env, id: string): Promise<Response> {
  const auth = await requireHermesScope(request, env, "transactions:write");
  const result = await env.DB.prepare("DELETE FROM transactions WHERE user_id = ? AND id = ?").bind(auth.userId, id).run();
  if ((result.meta.changes ?? 0) === 0) throw new HttpError(404, "Transaction not found", "NOT_FOUND");
  return ok();
}

function noStore(value: unknown, init: ResponseInit = {}): Response {
  const response = successJson(value, init);
  response.headers.set("cache-control", "no-store");
  return response;
}
