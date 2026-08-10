import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TransactionCreateBody } from "@renewlet/shared/schemas/transactions";
import { transactionService } from "@/services/transaction-service";

export const TRANSACTIONS_QUERY_KEY = ["transactions"] as const;

export function transactionsQueryOptions() {
  return { queryKey: TRANSACTIONS_QUERY_KEY, queryFn: () => transactionService.list() };
}

export function useTransactions() {
  return useQuery(transactionsQueryOptions());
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
