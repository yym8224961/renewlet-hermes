import type { ApiTransaction } from "@renewlet/shared/schemas/transactions";
import type { Subscription } from "@/types/subscription";
import { toSubscriptionMonthlyAmount } from "@/lib/subscription-billing";

export type CurrencyConvert = (amount: number | string, from: string, to: string) => number;

export interface MonthlyLedgerTransaction extends ApiTransaction {
  localDate: string;
  amountInDefaultCurrency: number;
}

/** 月度实际流水的分类细则；各类型分开保留，避免把收入/退款伪装成支出。 */
export interface MonthlyLedgerCategorySummary {
  category: string;
  transactionCount: number;
  expense: number;
  income: number;
  refund: number;
  netCashflow: number;
}

export interface MonthlySubscriptionCommitment {
  subscription: Subscription;
  monthlyAmount: number;
  amountInDefaultCurrency: number;
}

export interface MonthlyLedgerModel {
  month: string;
  defaultCurrency: string;
  subscriptionCommitment: number;
  expense: number;
  income: number;
  refund: number;
  netCashflow: number;
  subscriptions: MonthlySubscriptionCommitment[];
  transactions: MonthlyLedgerTransaction[];
  transactionsByDate: ReadonlyMap<string, MonthlyLedgerTransaction[]>;
  categorySummaries: MonthlyLedgerCategorySummary[];
}

export interface MonthlyCashflowDatum {
  month: string;
  expense: number;
  income: number;
  refund: number;
  netCashflow: number;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function instantLocalDate(instant: string, timeZone: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid transaction instant: ${instant}`);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return `${values.get("year")}-${values.get("month")}-${values.get("day")}`;
}

function activeSubscriptionCommitments(subscriptions: readonly Subscription[]): Subscription[] {
  return subscriptions.filter((subscription) => subscription.status === "active" || subscription.status === "trial");
}

export function buildMonthlyLedgerModel(input: {
  month: string;
  timeZone: string;
  defaultCurrency: string;
  subscriptions: readonly Subscription[];
  transactions: readonly ApiTransaction[];
  convert: CurrencyConvert;
}): MonthlyLedgerModel {
  if (!/^\d{4}-\d{2}$/.test(input.month)) throw new Error(`Invalid ledger month: ${input.month}`);

  const subscriptions = activeSubscriptionCommitments(input.subscriptions).map((subscription) => {
    const monthlyAmount = toSubscriptionMonthlyAmount(subscription.price, subscription);
    return {
      subscription,
      monthlyAmount,
      amountInDefaultCurrency: input.convert(monthlyAmount, subscription.currency, input.defaultCurrency),
    };
  });
  const transactions = input.transactions
    .map((transaction) => ({
      ...transaction,
      localDate: instantLocalDate(transaction.occurredAt, input.timeZone),
      amountInDefaultCurrency: input.convert(transaction.amount, transaction.currency, input.defaultCurrency),
    }))
    .filter((transaction) => transaction.localDate.startsWith(`${input.month}-`))
    .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt) || right.id.localeCompare(left.id));

  const transactionsByDate = new Map<string, MonthlyLedgerTransaction[]>();
  const categoryBuckets = new Map<string, {
    category: string;
    transactionCount: number;
    expense: number;
    income: number;
    refund: number;
  }>();
  let expense = 0;
  let income = 0;
  let refund = 0;
  for (const transaction of transactions) {
    const day = transactionsByDate.get(transaction.localDate) ?? [];
    day.push(transaction);
    transactionsByDate.set(transaction.localDate, day);
    const category = categoryBuckets.get(transaction.category) ?? {
      category: transaction.category,
      transactionCount: 0,
      expense: 0,
      income: 0,
      refund: 0,
    };
    category.transactionCount += 1;
    if (transaction.type === "expense") category.expense += transaction.amountInDefaultCurrency;
    else if (transaction.type === "income") category.income += transaction.amountInDefaultCurrency;
    else category.refund += transaction.amountInDefaultCurrency;
    categoryBuckets.set(transaction.category, category);
    if (transaction.type === "expense") expense += transaction.amountInDefaultCurrency;
    else if (transaction.type === "income") income += transaction.amountInDefaultCurrency;
    else refund += transaction.amountInDefaultCurrency;
  }

  expense = roundMoney(expense);
  income = roundMoney(income);
  refund = roundMoney(refund);
  const categorySummaries = Array.from(categoryBuckets.values())
    .map((category) => ({
      ...category,
      expense: roundMoney(category.expense),
      income: roundMoney(category.income),
      refund: roundMoney(category.refund),
      netCashflow: roundMoney(category.income + category.refund - category.expense),
    }))
    .sort((left, right) =>
      right.expense - left.expense
      || (right.income + right.refund) - (left.income + left.refund)
      || left.category.localeCompare(right.category, "zh-CN"));
  return {
    month: input.month,
    defaultCurrency: input.defaultCurrency,
    subscriptionCommitment: roundMoney(subscriptions.reduce((sum, item) => sum + item.amountInDefaultCurrency, 0)),
    expense,
    income,
    refund,
    netCashflow: roundMoney(income + refund - expense),
    subscriptions,
    transactions,
    transactionsByDate,
    categorySummaries,
  };
}

export function buildMonthlyCashflowSeries(input: {
  months: readonly string[];
  timeZone: string;
  defaultCurrency: string;
  transactions: readonly ApiTransaction[];
  convert: CurrencyConvert;
}): MonthlyCashflowDatum[] {
  const byMonth = new Map(input.months.map((month) => [month, { month, expense: 0, income: 0, refund: 0, netCashflow: 0 }]));
  for (const transaction of input.transactions) {
    const month = instantLocalDate(transaction.occurredAt, input.timeZone).slice(0, 7);
    const bucket = byMonth.get(month);
    if (!bucket) continue;
    const value = input.convert(transaction.amount, transaction.currency, input.defaultCurrency);
    if (transaction.type === "expense") bucket.expense += value;
    else if (transaction.type === "income") bucket.income += value;
    else bucket.refund += value;
  }
  return input.months.map((month) => {
    const bucket = byMonth.get(month)!;
    return {
      month,
      expense: roundMoney(bucket.expense),
      income: roundMoney(bucket.income),
      refund: roundMoney(bucket.refund),
      netCashflow: roundMoney(bucket.income + bucket.refund - bucket.expense),
    };
  });
}
