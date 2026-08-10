import { z } from "zod";
import { moneyStringSchema } from "../money";
import { apiSuccessResponseSchema } from "./api";
import { okResponseSchema } from "./common";

export const TRANSACTION_TYPES = ["expense", "income", "refund"] as const;
export const TRANSACTION_SOURCES = ["web", "hermes", "import", "bank", "alipay", "wechat"] as const;

const instantSchema = z.string().trim().min(1).refine((value) => !Number.isNaN(Date.parse(value)), "Invalid datetime");
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const tagsSchema = z.array(z.string().trim().min(1).max(40)).max(100).default([]);

const transactionWriteShape = {
  type: z.enum(TRANSACTION_TYPES),
  amount: moneyStringSchema,
  currency: z.string().trim().regex(/^[A-Z]{3}$/),
  occurredAt: instantSchema,
  category: z.string().trim().min(1).max(80),
  merchant: optionalText(120),
  paymentMethod: optionalText(80),
  subscriptionId: optionalText(128),
  note: optionalText(5000),
  tags: tagsSchema,
  source: z.enum(TRANSACTION_SOURCES).default("web"),
  sourceRef: optionalText(255),
  idempotencyKey: optionalText(255),
} satisfies z.ZodRawShape;

export const transactionCreateBodySchema = z.object(transactionWriteShape).strict();
export const transactionUpdateBodySchema = z.object({
  ...transactionWriteShape,
  tags: z.array(z.string().trim().min(1).max(40)).max(100).optional(),
  source: z.enum(TRANSACTION_SOURCES).optional(),
}).strict().partial()
  .refine((value) => Object.keys(value).length > 0, "Empty payload");

export const apiTransactionSchema = z.object({
  id: z.string(),
  type: z.enum(TRANSACTION_TYPES),
  amount: moneyStringSchema,
  currency: z.string().regex(/^[A-Z]{3}$/),
  occurredAt: instantSchema,
  category: z.string().min(1),
  merchant: z.string().nullable(),
  paymentMethod: z.string().nullable(),
  subscriptionId: z.string().nullable(),
  note: z.string().nullable(),
  tags: z.array(z.string()),
  source: z.enum(TRANSACTION_SOURCES),
  sourceRef: z.string().nullable(),
  idempotencyKey: z.string().nullable(),
  createdAt: instantSchema,
  updatedAt: instantSchema,
}).strict();

export const transactionsListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().trim().min(1).max(512).optional(),
  type: z.enum(TRANSACTION_TYPES).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  currency: z.string().trim().regex(/^[A-Z]{3}$/).optional(),
  subscriptionId: z.string().trim().min(1).max(128).optional(),
  from: instantSchema.optional(),
  to: instantSchema.optional(),
}).strict().refine((value) => !value.from || !value.to || value.from <= value.to, {
  path: ["to"], message: "Invalid date range",
});

export const transactionsListPayloadSchema = z.object({
  transactions: z.array(apiTransactionSchema),
  nextCursor: z.string().nullable(),
  total: z.number().int().nonnegative(),
}).strict();
export const transactionsListResponseSchema = apiSuccessResponseSchema(transactionsListPayloadSchema);

export const transactionPayloadSchema = z.object({ transaction: apiTransactionSchema }).strict();
export const transactionResponseSchema = apiSuccessResponseSchema(transactionPayloadSchema);
export const transactionDeleteResponseSchema = okResponseSchema;

export type ApiTransaction = z.infer<typeof apiTransactionSchema>;
export type TransactionCreateBody = z.infer<typeof transactionCreateBodySchema>;
export type TransactionUpdateBody = z.infer<typeof transactionUpdateBodySchema>;
export type TransactionsListQuery = z.infer<typeof transactionsListQuerySchema>;
export type TransactionsListResponse = z.infer<typeof transactionsListPayloadSchema>;
