import { apiFetch } from "@/lib/api-client";
import {
  transactionDeleteResponseSchema,
  transactionResponseSchema,
  transactionsListResponseSchema,
  type ApiTransaction,
  type TransactionCreateBody,
  type TransactionsListQuery,
} from "@renewlet/shared/schemas/transactions";

export type TransactionListFilters = Pick<TransactionsListQuery, "type" | "category" | "currency" | "subscriptionId" | "from" | "to">;

export const transactionService = {
  async list(filters: TransactionListFilters = {}): Promise<{ transactions: ApiTransaction[]; total: number }> {
    const params = new URLSearchParams({ limit: "100" });
    for (const [key, value] of Object.entries(filters)) {
      if (value) params.set(key, value);
    }
    const data = await apiFetch(`/api/app/transactions?${params.toString()}`, transactionsListResponseSchema);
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
