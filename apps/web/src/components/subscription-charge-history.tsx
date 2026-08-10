import { Plus, ReceiptText } from "lucide-react";
import type { Subscription } from "@/types/subscription";
import { Button } from "@/components/ui/button";
import { useSubscriptionTransactions } from "@/hooks/use-transactions";
import { useI18n } from "@/i18n/I18nProvider";

interface SubscriptionChargeHistoryProps {
  subscription: Subscription;
  onRecordCharge: (subscription: Subscription) => void;
}

export function SubscriptionChargeHistory({ subscription, onRecordCharge }: SubscriptionChargeHistoryProps) {
  const { t, formatCurrency, formatDateTime } = useI18n();
  const query = useSubscriptionTransactions(subscription.id);
  const transactions = query.data?.transactions ?? [];

  return (
    <div className="grid gap-3 border-t border-border pt-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
            <ReceiptText className="h-4 w-4 text-primary" />
            {t("transaction.subscriptionCharges")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("transaction.subscriptionChargesHelp")}
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => onRecordCharge(subscription)}>
          <Plus className="h-4 w-4" />
          {t("transaction.recordCharge")}
        </Button>
      </div>

      {query.isLoading ? <p className="text-sm text-muted-foreground">{t("common.loading")}</p> : null}
      {query.isError ? <p className="text-sm text-destructive">{t("transaction.loadFailed")}</p> : null}
      {!query.isLoading && !query.isError && transactions.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
          {t("transaction.noSubscriptionCharges")}
        </p>
      ) : null}
      {transactions.length > 0 ? (
        <div className="grid gap-2">
          {transactions.slice(0, 5).map((transaction) => (
            <div key={transaction.id} className="flex items-center gap-3 rounded-lg border border-border bg-secondary/30 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{transaction.merchant || transaction.category}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {formatDateTime(transaction.occurredAt, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}
                  {transaction.paymentMethod ? ` · ${transaction.paymentMethod}` : ""}
                </p>
              </div>
              <span className={transaction.type === "expense" ? "font-mono text-sm font-semibold text-rose-500" : "font-mono text-sm font-semibold text-emerald-500"}>
                {transaction.type === "expense" ? "−" : "+"}{formatCurrency(transaction.amount, transaction.currency)}
              </span>
            </div>
          ))}
          <p className="text-right text-xs text-muted-foreground">
            {t("transaction.subscriptionChargeCount", { count: query.data?.total ?? transactions.length })}
          </p>
        </div>
      ) : null}
    </div>
  );
}
