import { useMemo, useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, Plus, ReceiptText, Trash2 } from "lucide-react";
import { Header } from "@/components/header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCreateTransaction, useDeleteTransaction, useTransactions } from "@/hooks/use-transactions";
import { useSubscriptions } from "@/hooks/use-subscriptions";
import type { TransactionCreateBody } from "@renewlet/shared/schemas/transactions";

const categories = ["餐饮", "交通", "购物", "居住", "娱乐", "工资", "退款", "其他"];

export default function TransactionsPage() {
  const list = useTransactions();
  const create = useCreateTransaction();
  const remove = useDeleteTransaction();
  const subscriptionsQuery = useSubscriptions();
  const [type, setType] = useState<TransactionCreateBody["type"]>("expense");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("餐饮");
  const [merchant, setMerchant] = useState("");
  const [subscriptionId, setSubscriptionId] = useState<string | null>(null);
  const selectedSubscription = subscriptionsQuery.data?.find((item) => item.id === subscriptionId);
  const subscriptionNames = useMemo(() => new Map((subscriptionsQuery.data ?? []).map((item) => [item.id, item.name])), [subscriptionsQuery.data]);
  const categoryOptions = categories.includes(category) ? categories : [category, ...categories];

  const totals = useMemo(() => (list.data?.transactions ?? []).reduce((result, item) => {
    const amountValue = Number(item.amount);
    if (item.type === "expense") result.expense += amountValue;
    else result.income += amountValue;
    return result;
  }, { expense: 0, income: 0 }), [list.data]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!amount || Number(amount) < 0) return;
    await create.mutateAsync({
      type, amount, currency: selectedSubscription?.currency ?? "CNY", occurredAt: new Date().toISOString(), category,
      merchant: merchant.trim() || null, paymentMethod: selectedSubscription?.paymentMethod ?? null, subscriptionId,
      note: null, tags: [], source: "web", sourceRef: null, idempotencyKey: null,
    });
    setAmount("");
    setMerchant("");
  }

  return (
    <div className="min-h-screen bg-background pb-24 md:pb-8">
      <Header />
      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-semibold"><ReceiptText className="h-6 w-6 text-primary" />流水</h2>
          <p className="mt-1 text-sm text-muted-foreground">记录实际发生的收入与支出；订阅续费不会自动生成流水。</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Card><CardHeader className="pb-2"><CardDescription>支出</CardDescription><CardTitle className="flex items-center gap-2 text-2xl text-rose-500"><ArrowUpRight className="h-5 w-5" />¥{totals.expense.toFixed(2)}</CardTitle></CardHeader></Card>
          <Card><CardHeader className="pb-2"><CardDescription>收入与退款</CardDescription><CardTitle className="flex items-center gap-2 text-2xl text-emerald-500"><ArrowDownLeft className="h-5 w-5" />¥{totals.income.toFixed(2)}</CardTitle></CardHeader></Card>
        </div>

        <Card>
          <CardHeader><CardTitle className="text-lg">快速记一笔</CardTitle><CardDescription>网页端用于补录与修正；Hermes 接口会复用同一份数据契约。</CardDescription></CardHeader>
          <CardContent>
            <form onSubmit={submit} className="grid gap-4 md:grid-cols-6 md:items-end">
              <div className="space-y-2"><Label>类型</Label><Select value={type} onValueChange={(value) => setType(value as TransactionCreateBody["type"])}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="expense">支出</SelectItem><SelectItem value="income">收入</SelectItem><SelectItem value="refund">退款</SelectItem></SelectContent></Select></div>
              <div className="space-y-2"><Label htmlFor="transaction-amount">金额</Label><Input id="transaction-amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(event) => setAmount(event.target.value)} required /></div>
              <div className="space-y-2"><Label>分类</Label><Select value={category} onValueChange={setCategory}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{categoryOptions.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-2"><Label htmlFor="transaction-merchant">商户 / 来源</Label><Input id="transaction-merchant" placeholder="可选" value={merchant} onChange={(event) => setMerchant(event.target.value)} /></div>
              <div className="space-y-2"><Label>关联订阅</Label><Select value={subscriptionId ?? "none"} onValueChange={(value) => {
                const next = value === "none" ? null : subscriptionsQuery.data?.find((item) => item.id === value) ?? null;
                setSubscriptionId(next?.id ?? null);
                if (next) {
                  setAmount(next.price);
                  setMerchant(next.name);
                  setCategory(next.category);
                }
              }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">不关联</SelectItem>{(subscriptionsQuery.data ?? []).map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select></div>
              <Button type="submit" disabled={create.isPending}><Plus className="mr-2 h-4 w-4" />{create.isPending ? "保存中…" : "添加流水"}</Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-lg">最近流水</CardTitle><CardDescription>{list.data?.total ?? 0} 条记录</CardDescription></CardHeader>
          <CardContent className="space-y-2">
            {list.isLoading ? <p className="py-8 text-center text-muted-foreground">加载中…</p> : null}
            {list.isError ? <p className="py-8 text-center text-destructive">流水加载失败，请稍后重试。</p> : null}
            {!list.isLoading && !list.data?.transactions.length ? <p className="py-8 text-center text-muted-foreground">还没有流水，先记第一笔吧。</p> : null}
            {list.data?.transactions.map((item) => (
              <div key={item.id} className="flex items-center gap-3 rounded-lg border p-3">
                <div className={`rounded-full p-2 ${item.type === "expense" ? "bg-rose-500/10 text-rose-500" : "bg-emerald-500/10 text-emerald-500"}`}>{item.type === "expense" ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownLeft className="h-4 w-4" />}</div>
                <div className="min-w-0 flex-1"><p className="truncate font-medium">{item.merchant || item.category}</p><p className="text-xs text-muted-foreground">{new Date(item.occurredAt).toLocaleString()} · {item.category} · {item.source}{item.subscriptionId ? ` · ${subscriptionNames.get(item.subscriptionId) ?? "已关联订阅"}` : ""}</p></div>
                <p className={`font-mono font-semibold ${item.type === "expense" ? "text-rose-500" : "text-emerald-500"}`}>{item.type === "expense" ? "−" : "+"}{item.currency} {item.amount}</p>
                <Button variant="ghost" size="icon" aria-label="删除流水" disabled={remove.isPending} onClick={() => remove.mutate(item.id)}><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
