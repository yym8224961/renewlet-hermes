import { useEffect, useState, type FormEvent } from "react";
import { ReceiptText } from "lucide-react";
import { toast } from "sonner";
import type { Subscription } from "@/types/subscription";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreateTransaction } from "@/hooks/use-transactions";
import { useI18n } from "@/i18n/I18nProvider";

function localDateTimeInputValue(date = new Date()): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

interface RecordSubscriptionChargeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subscription: Subscription | null;
}

export function RecordSubscriptionChargeDialog({ open, onOpenChange, subscription }: RecordSubscriptionChargeDialogProps) {
  const { t } = useI18n();
  const create = useCreateTransaction();
  const [amount, setAmount] = useState("");
  const [occurredAt, setOccurredAt] = useState(localDateTimeInputValue);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!open || !subscription) return;
    setAmount(subscription.price);
    setOccurredAt(localDateTimeInputValue());
    setNote("");
  }, [open, subscription]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!subscription || !amount.trim()) return;
    const parsedDate = new Date(occurredAt);
    if (!Number.isFinite(Number(amount)) || Number(amount) < 0 || Number.isNaN(parsedDate.getTime())) return;
    try {
      await create.mutateAsync({
        type: "expense",
        amount: amount.trim(),
        currency: subscription.currency,
        occurredAt: parsedDate.toISOString(),
        category: subscription.category,
        merchant: subscription.name,
        paymentMethod: subscription.paymentMethod ?? null,
        subscriptionId: subscription.id,
        note: note.trim() || null,
        tags: ["subscription-charge"],
        source: "web",
        sourceRef: null,
        idempotencyKey: null,
      });
      toast.success(t("transaction.chargeRecorded"));
      onOpenChange(false);
    } catch {
      toast.error(t("transaction.chargeRecordFailed"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-card sm:max-w-md">
        <form onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ReceiptText className="h-5 w-5 text-primary" />
              {t("transaction.recordChargeTitle")}
            </DialogTitle>
            <DialogDescription>
              {t("transaction.recordChargeDescription", { name: subscription?.name ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="subscription-charge-amount">{t("transaction.amount")}</Label>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                <Input id="subscription-charge-amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required />
                <span className="text-sm font-medium text-muted-foreground">{subscription?.currency}</span>
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="subscription-charge-time">{t("transaction.occurredAt")}</Label>
              <Input id="subscription-charge-time" type="datetime-local" value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)} required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="subscription-charge-note">{t("transaction.note")}</Label>
              <Input id="subscription-charge-note" value={note} onChange={(event) => setNote(event.target.value)} placeholder={t("transaction.notePlaceholder")} />
            </div>
            <p className="text-xs leading-5 text-muted-foreground">{t("transaction.actualChargeBoundary")}</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button>
            <Button type="submit" disabled={create.isPending || !subscription || !amount.trim()}>
              {create.isPending ? t("common.saving") : t("transaction.recordCharge")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
