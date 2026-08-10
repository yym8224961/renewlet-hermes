import { z } from "zod";
import { apiSuccessResponseSchema } from "./api";
import { okResponseSchema } from "./common";
import { SUBSCRIPTION_STATUSES } from "../runtime";
import {
  transactionCreateBodySchema,
  transactionPayloadSchema,
  transactionsListPayloadSchema,
  transactionsListQuerySchema,
} from "./transactions";

export const HERMES_SCOPES = ["transactions:read", "transactions:write"] as const;
export const hermesScopeSchema = z.enum(HERMES_SCOPES);
export const hermesScopesSchema = z.array(hermesScopeSchema).min(1).max(HERMES_SCOPES.length)
  .refine((scopes) => new Set(scopes).size === scopes.length, "Duplicate scope");
export const hermesTokenPlainSchema = z.string().trim().regex(/^rlh_[A-Za-z0-9_-]{43}$/);

export const hermesTokenSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1).max(80),
  tokenPrefix: z.string().trim().min(6).max(16),
  scopes: hermesScopesSchema,
  createdAt: z.string().trim().min(1),
  lastUsedAt: z.string().trim().min(1).nullable().optional(),
}).strict();

export const hermesTokensListPayloadSchema = z.object({ tokens: z.array(hermesTokenSchema) }).strict();
export const hermesTokensListResponseSchema = apiSuccessResponseSchema(hermesTokensListPayloadSchema);
export const hermesTokenCreateRequestSchema = z.object({ name: z.string().trim().min(1).max(80) }).strict();
export const hermesTokenCreatePayloadSchema = z.object({
  token: hermesTokenSchema,
  plainToken: hermesTokenPlainSchema,
}).strict();
export const hermesTokenCreateResponseSchema = apiSuccessResponseSchema(hermesTokenCreatePayloadSchema);
export const hermesTokenDeleteResponseSchema = okResponseSchema;

// Hermes 写入必须带幂等键，避免消息网关重试或 Agent 重跑造成重复记账；source 由服务端固定为 hermes。
export const hermesTransactionCreateBodySchema = transactionCreateBodySchema.omit({ source: true, idempotencyKey: true }).extend({
  idempotencyKey: z.string().trim().min(1).max(255),
}).strict();
export const hermesTransactionUpdateBodySchema = transactionCreateBodySchema.omit({ source: true }).partial().strict()
  .refine((value) => Object.keys(value).length > 0, "Empty payload");
export const hermesTransactionsListQuerySchema = transactionsListQuerySchema;
export const hermesTransactionsListPayloadSchema = transactionsListPayloadSchema;
export const hermesTransactionsListResponseSchema = apiSuccessResponseSchema(hermesTransactionsListPayloadSchema);
export const hermesTransactionPayloadSchema = transactionPayloadSchema;
export const hermesTransactionResponseSchema = apiSuccessResponseSchema(hermesTransactionPayloadSchema);
export const hermesTransactionDeleteResponseSchema = okResponseSchema;

export const hermesSubscriptionOptionsQuerySchema = z.object({
  query: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict();
export const hermesSubscriptionOptionSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  price: z.string().trim().min(1),
  currency: z.string().trim().regex(/^[A-Z]{3}$/),
  paymentMethod: z.string().nullable(),
  nextBillingDate: z.string().trim().min(1),
  status: z.enum(SUBSCRIPTION_STATUSES),
}).strict();
export const hermesSubscriptionOptionsPayloadSchema = z.object({
  subscriptions: z.array(hermesSubscriptionOptionSchema),
}).strict();
export const hermesSubscriptionOptionsResponseSchema = apiSuccessResponseSchema(hermesSubscriptionOptionsPayloadSchema);

export type HermesScope = z.infer<typeof hermesScopeSchema>;
export type HermesToken = z.infer<typeof hermesTokenSchema>;
export type HermesTransactionCreateBody = z.infer<typeof hermesTransactionCreateBodySchema>;
export type HermesTransactionUpdateBody = z.infer<typeof hermesTransactionUpdateBodySchema>;
export type HermesSubscriptionOption = z.infer<typeof hermesSubscriptionOptionSchema>;
