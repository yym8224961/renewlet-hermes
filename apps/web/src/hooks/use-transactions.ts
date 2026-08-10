import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TransactionCreateBody } from "@renewlet/shared/schemas/transactions";
import { transactionService, type TransactionListFilters } from "@/services/transaction-service";

export const TRANSACTIONS_QUERY_KEY = ["transactions"] as const;

export function transactionsQueryOptions(filters: TransactionListFilters = {}) {
  return { queryKey: [...TRANSACTIONS_QUERY_KEY, filters] as const, queryFn: () => transactionService.list(filters) };
}

export function useTransactions(filters: TransactionListFilters = {}, enabled = true) {
  return useQuery({ ...transactionsQueryOptions(filters), enabled });
}

export function useSubscriptionTransactions(subscriptionId: string, enabled = true) {
  return useTransactions({ subscriptionId }, enabled && subscriptionId.length > 0);
}

export function useCreateTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: TransactionCreateBody) => transactionService.create(body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TRANSACTIONS_QUERY_KEY }),
  });
}

export function useDeleteTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => transactionService.delete(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TRANSACTIONS_QUERY_KEY }),
  });
}
