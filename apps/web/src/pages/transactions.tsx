import { useMemo, useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowLeft, ArrowRight, ArrowUpRight, CalendarRange, Plus, ReceiptText, RotateCcw, Trash2, WalletCards } from "lucide-react";
import { Header } from "@/components/header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCreateTransaction, useDeleteTransaction, useTransactions } from "@/hooks/use-transactions";
import { useSubscriptions } from "@/hooks/use-subscriptions";
import { useSettings } from "@/hooks/use-settings";
import { useReportExchangeRates } from "@/hooks/use-report-exchange-rates";
import { useCustomConfig } from "@/contexts/CustomConfigContext";
import { TransactionCategoryChart } from "@/components/transaction-category-chart";
import { buildMonthlyLedgerModel, instantLocalDate } from "@/modules/ledger/domain/monthly-ledger-model";
import type { TransactionCreateBody } from "@renewlet/shared/schemas/transactions";
import { useI18n } from "@/i18n/I18nProvider";

const categories = ["餐饮", "交通", "购物", "居住", "娱乐", "工资", "退款", "其他"];

function moveMonth(month: string, offset: number): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

function LedgerAmountCard({ label, value, currency, tone = "default" }: {
  label: string;
  value: number;
  currency: string;
  tone?: "default" | "expense" | "income" | "refund";
}) {
  const toneClass = {
    default: "text-foreground",
    expense: "text-rose-500",
    income: "text-emerald-500",
    refund: "text-amber-500",
  }[tone];
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardDescription>{label}</CardDescription>
        <CardTitle className={`text-2xl ${toneClass}`}>
          {new Intl.NumberFormat("zh-CN", { style: "currency", currency }).format(value)}
        </CardTitle>
      </CardHeader>
    </Card>
  );
}

export default function TransactionsPage() {
  const list = useTransactions();
  const create = useCreateTransaction();
  const remove = useDeleteTransaction();
  const subscriptionsQuery = useSubscriptions();
  const settingsQuery = useSettings();
  const { config } = useCustomConfig();
  const settings = settingsQuery.data;
  const { label } = useI18n();
  const timeZone = settings?.timezone ?? "UTC";
  const defaultCurrency = settings?.defaultCurrency ?? "CNY";
  const { convert } = useReportExchangeRates(settings?.exchangeRateProvider);
  // 只有用户切换月份后才固定选择；这样 settings 异步加载完成时，初始月份仍按用户时区计算。
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const month = selectedMonth ?? instantLocalDate(new Date().toISOString(), timeZone).slice(0, 7);
  const [type, setType] = useState<TransactionCreateBody["type"]>("expense");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("餐饮");
  const [merchant, setMerchant] = useState("");
  const [subscriptionId, setSubscriptionId] = useState<string | null>(null);
  const subscriptions = useMemo(() => subscriptionsQuery.data ?? [], [subscriptionsQuery.data]);
  const categoryByValue = useMemo(() => new Map(config.categories.map((category) => [category.value, category])), [config.categories]);
  const moneyFormatter = useMemo(() => new Intl.NumberFormat("zh-CN", { style: "currency", currency: defaultCurrency }), [defaultCurrency]);
  const selectedSubscription = subscriptions.find((item) => item.id === subscriptionId);
  const subscriptionNames = useMemo(() => new Map(subscriptions.map((item) => [item.id, item.name])), [subscriptions]);
  const categoryOptions = categories.includes(category) ? categories : [category, ...categories];
  const ledger = useMemo(() => buildMonthlyLedgerModel({
    month,
    timeZone,
    defaultCurrency,
    subscriptions,
    transactions: list.data?.transactions ?? [],
    convert,
  }), [month, timeZone, defaultCurrency, subscriptions, list.data?.transactions, convert]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!amount || Number(amount) < 0) return;
    await create.mutateAsync({
      type,
      amount,
      currency: selectedSubscription?.currency ?? defaultCurrency,
      occurredAt: new Date().toISOString(),
      category,
      merchant: merchant.trim() || null,
      paymentMethod: selectedSubscription?.paymentMethod ?? null,
      subscriptionId,
      note: null,
      tags: [],
      source: "web",
      sourceRef: null,
      idempotencyKey: null,
    });
    setAmount("");
    setMerchant("");
  }

  return (
    <div className="min-h-screen bg-background pb-24 md:pb-8">
      <Header />
      <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-semibold"><WalletCards className="h-6 w-6 text-primary" />月度总账</h1>
            <p className="mt-1 text-sm text-muted-foreground">同月对照订阅承诺与实际流水；预计订阅费不会自动重复计入实际支出。</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" aria-label="上个月" onClick={() => setSelectedMonth(moveMonth(month, -1))}><ArrowLeft className="h-4 w-4" /></Button>
            <div className="min-w-32 rounded-md border bg-card px-4 py-2 text-center font-medium"><CalendarRange className="mr-2 inline h-4 w-4 text-primary" />{month}</div>
            <Button variant="outline" size="icon" aria-label="下个月" onClick={() => setSelectedMonth(moveMonth(month, 1))}><ArrowRight className="h-4 w-4" /></Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <LedgerAmountCard label="订阅月度承诺" value={ledger.subscriptionCommitment} currency={defaultCurrency} />
          <LedgerAmountCard label="实际支出" value={ledger.expense} currency={defaultCurrency} tone="expense" />
          <LedgerAmountCard label="实际收入" value={ledger.income} currency={defaultCurrency} tone="income" />
          <LedgerAmountCard label="实际退款" value={ledger.refund} currency={defaultCurrency} tone="refund" />
          <LedgerAmountCard label="净现金流（收入 + 退款 − 支出）" value={ledger.netCashflow} currency={defaultCurrency} tone={ledger.netCashflow >= 0 ? "income" : "expense"} />
        </div>

        <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <Card data-testid="monthly-transaction-category-card">
            <CardHeader>
              <CardTitle className="text-lg">本月支出分类</CardTitle>
              <CardDescription>只统计实际支出；收入和退款在右侧细则中单独列出，不混入开销占比。</CardDescription>
            </CardHeader>
            <CardContent>
              <TransactionCategoryChart summaries={ledger.categorySummaries} categories={config.categories} defaultCurrency={defaultCurrency} />
            </CardContent>
          </Card>

          <Card data-testid="monthly-transaction-category-details">
            <CardHeader>
              <CardTitle className="text-lg">流水分类细则</CardTitle>
              <CardDescription>按分类汇总该月实际流水；净额 = 收入 + 退款 − 支出。</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full min-w-[620px] text-sm">
                <thead className="border-b bg-muted/30 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">分类</th>
                    <th className="px-4 py-3 text-right font-medium">笔数</th>
                    <th className="px-4 py-3 text-right font-medium">支出</th>
                    <th className="px-4 py-3 text-right font-medium">收入</th>
                    <th className="px-4 py-3 text-right font-medium">退款</th>
                    <th className="px-4 py-3 text-right font-medium">净额</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.categorySummaries.map((item) => (
                    <tr key={item.category} className="border-b last:border-0">
                      <td className="px-4 py-3 font-medium">{categoryByValue.get(item.category) ? label(categoryByValue.get(item.category)!.labels) : item.category}</td>
                      <td className="px-4 py-3 text-right text-muted-foreground">{item.transactionCount}</td>
                      <td className="px-4 py-3 text-right text-rose-500">{moneyFormatter.format(item.expense)}</td>
                      <td className="px-4 py-3 text-right text-emerald-500">{moneyFormatter.format(item.income)}</td>
                      <td className="px-4 py-3 text-right text-amber-500">{moneyFormatter.format(item.refund)}</td>
                      <td className={`px-4 py-3 text-right font-semibold ${item.netCashflow >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{moneyFormatter.format(item.netCashflow)}</td>
                    </tr>
                  ))}
                  {ledger.categorySummaries.length === 0 ? (
                    <tr><td className="px-4 py-8 text-center text-muted-foreground" colSpan={6}>这个月还没有分类流水。</td></tr>
                  ) : null}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg"><ReceiptText className="h-5 w-5" />实际流水</CardTitle>
              <CardDescription>{month} 共 {ledger.transactions.length} 笔；统计会追踪全部分页，不止前 100 笔。</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {list.isLoading ? <p className="py-8 text-center text-muted-foreground">加载中…</p> : null}
              {list.isError ? <p className="py-8 text-center text-destructive">流水加载失败，请稍后重试。</p> : null}
              {!list.isLoading && ledger.transactions.length === 0 ? <p className="py-8 text-center text-muted-foreground">这个月还没有实际流水。</p> : null}
              {ledger.transactions.map((item) => {
                const isExpense = item.type === "expense";
                const isRefund = item.type === "refund";
                return (
                  <div key={item.id} className="flex items-center gap-3 rounded-lg border p-3">
                    <div className={`rounded-full p-2 ${isExpense ? "bg-rose-500/10 text-rose-500" : isRefund ? "bg-amber-500/10 text-amber-500" : "bg-emerald-500/10 text-emerald-500"}`}>
                      {isExpense ? <ArrowUpRight className="h-4 w-4" /> : isRefund ? <RotateCcw className="h-4 w-4" /> : <ArrowDownLeft className="h-4 w-4" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{item.merchant || item.category}</p>
                      <p className="text-xs text-muted-foreground">{item.localDate} · {item.category} · {item.source}{item.subscriptionId ? ` · ${subscriptionNames.get(item.subscriptionId) ?? "已关联订阅"}` : ""}</p>
                    </div>
                    <p className={`font-mono font-semibold ${isExpense ? "text-rose-500" : isRefund ? "text-amber-500" : "text-emerald-500"}`}>{isExpense ? "−" : "+"}{item.currency} {item.amount}</p>
                    <Button variant="ghost" size="icon" aria-label="删除流水" disabled={remove.isPending} onClick={() => remove.mutate(item.id)}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">订阅费用</CardTitle>
              <CardDescription>当前有效订阅按计费周期折算的月度承诺，仅供对照，不代表已经扣款。</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {ledger.subscriptions.filter((item) => item.monthlyAmount > 0).map((item) => (
                <div key={item.subscription.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div className="min-w-0"><p className="truncate font-medium">{item.subscription.name}</p><p className="text-xs text-muted-foreground">{item.subscription.billingCycle} · 下次 {item.subscription.nextBillingDate}</p></div>
                  <p className="shrink-0 font-mono text-sm">{new Intl.NumberFormat("zh-CN", { style: "currency", currency: defaultCurrency }).format(item.amountInDefaultCurrency)}/月</p>
                </div>
              ))}
              {ledger.subscriptions.every((item) => item.monthlyAmount <= 0) ? <p className="py-8 text-center text-muted-foreground">没有可折算的有效订阅。</p> : null}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader><CardTitle className="text-lg">快速记一笔</CardTitle><CardDescription>网页与 Hermes 使用同一份实际流水数据；关联订阅只建立关系，不会再生成第二笔支出。</CardDescription></CardHeader>
          <CardContent>
            <form onSubmit={submit} className="grid gap-4 md:grid-cols-6 md:items-end">
              <div className="space-y-2"><Label>类型</Label><Select value={type} onValueChange={(value) => setType(value as TransactionCreateBody["type"])}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="expense">支出</SelectItem><SelectItem value="income">收入</SelectItem><SelectItem value="refund">退款</SelectItem></SelectContent></Select></div>
              <div className="space-y-2"><Label htmlFor="transaction-amount">金额</Label><Input id="transaction-amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(event) => setAmount(event.target.value)} required /></div>
              <div className="space-y-2"><Label>分类</Label><Select value={category} onValueChange={setCategory}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{categoryOptions.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-2"><Label htmlFor="transaction-merchant">商户 / 来源</Label><Input id="transaction-merchant" placeholder="可选" value={merchant} onChange={(event) => setMerchant(event.target.value)} /></div>
              <div className="space-y-2"><Label>关联订阅</Label><Select value={subscriptionId ?? "none"} onValueChange={(value) => {
                const next = value === "none" ? null : subscriptions.find((item) => item.id === value) ?? null;
                setSubscriptionId(next?.id ?? null);
                if (next) { setAmount(next.price); setMerchant(next.name); setCategory(next.category); }
              }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">不关联</SelectItem>{subscriptions.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select></div>
              <Button type="submit" disabled={create.isPending}><Plus className="mr-2 h-4 w-4" />{create.isPending ? "保存中…" : "添加流水"}</Button>
            </form>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
