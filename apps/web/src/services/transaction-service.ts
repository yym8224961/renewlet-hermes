import { apiFetch } from "@/lib/api-client";
import {
  transactionDeleteResponseSchema,
  transactionResponseSchema,
  transactionsListResponseSchema,
  type ApiTransaction,
  type TransactionCreateBody,
} from "@renewlet/shared/schemas/transactions";

export const transactionService = {
  async list(): Promise<{ transactions: ApiTransaction[]; total: number }> {
    const data = await apiFetch("/api/app/transactions?limit=100", transactionsListResponseSchema);
    return { transactions: data.transactions, total: data.total };
  },

  async create(body: TransactionCreateBody): Promise<ApiTransaction> {
    const data = await apiFetch("/api/app/transactions", transactionResponseSchema, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return data.transaction;
  },

  async delete(id: string): Promise<void> {
    await apiFetch(`/api/app/transactions/${id}`, transactionDeleteResponseSchema, { method: "DELETE" });
  },
};
