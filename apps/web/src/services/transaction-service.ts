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
    const baseParams = new URLSearchParams({ limit: "100" });
    for (const [key, value] of Object.entries(filters)) {
      if (value) baseParams.set(key, value);
    }
    const transactions: ApiTransaction[] = [];
    const seenCursors = new Set<string>();
    let cursor: string | null = null;
    let total: number;

    do {
      const params = new URLSearchParams(baseParams);
      if (cursor) params.set("cursor", cursor);
      const data = await apiFetch(`/api/app/transactions?${params.toString()}`, transactionsListResponseSchema);
      transactions.push(...data.transactions);
      total = data.total;
      if (data.nextCursor && seenCursors.has(data.nextCursor)) {
        throw new Error("Transaction pagination returned a repeated cursor");
      }
      cursor = data.nextCursor;
      if (cursor) seenCursors.add(cursor);
    } while (cursor);

    return { transactions, total };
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
