import { describe, expect, it } from "vitest";
import type { ApiTransaction } from "@renewlet/shared/schemas/transactions";
import { buildMonthlyCashflowSeries, buildMonthlyLedgerModel, instantLocalDate } from "./monthly-ledger-model";

function transaction(id: string, type: ApiTransaction["type"], amount: string, occurredAt: string, category = "test"): ApiTransaction {
  return {
    id, type, amount, currency: "CNY", occurredAt, category, merchant: null,
    paymentMethod: null, subscriptionId: null, note: null, tags: [], source: "web",
    sourceRef: null, idempotencyKey: null, createdAt: occurredAt, updatedAt: occurredAt,
  };
}

describe("monthly ledger model", () => {
  it("assigns actual transactions to the user's local calendar date", () => {
    expect(instantLocalDate("2026-08-31T16:30:00Z", "Asia/Shanghai")).toBe("2026-09-01");
  });

  it("keeps subscription commitments separate from actual cashflow", () => {
    const model = buildMonthlyLedgerModel({
      month: "2026-08",
      timeZone: "Asia/Shanghai",
      defaultCurrency: "CNY",
      subscriptions: [],
      transactions: [
        transaction("expense", "expense", "100", "2026-08-10T08:00:00Z"),
        transaction("income", "income", "300", "2026-08-11T08:00:00Z"),
        transaction("refund", "refund", "20", "2026-08-12T08:00:00Z"),
      ],
      convert: (amount) => Number(amount),
    });

    expect(model).toMatchObject({ expense: 100, income: 300, refund: 20, netCashflow: 220 });
    expect(model.subscriptionCommitment).toBe(0);
    expect(model.transactionsByDate.get("2026-08-10")?.[0]?.id).toBe("expense");
  });

  it("summarizes every actual-flow category with separate expense, income, and refund details", () => {
    const model = buildMonthlyLedgerModel({
      month: "2026-08",
      timeZone: "UTC",
      defaultCurrency: "CNY",
      subscriptions: [],
      transactions: [
        transaction("food-1", "expense", "100", "2026-08-10T08:00:00Z", "餐饮"),
        transaction("food-2", "expense", "30", "2026-08-11T08:00:00Z", "餐饮"),
        transaction("food-refund", "refund", "20", "2026-08-12T08:00:00Z", "餐饮"),
        transaction("transport", "expense", "50", "2026-08-13T08:00:00Z", "交通"),
        transaction("salary", "income", "300", "2026-08-14T08:00:00Z", "工资"),
      ],
      convert: (amount) => Number(amount),
    });

    expect(model.categorySummaries).toEqual([
      { category: "餐饮", transactionCount: 3, expense: 130, income: 0, refund: 20, netCashflow: -110 },
      { category: "交通", transactionCount: 1, expense: 50, income: 0, refund: 0, netCashflow: -50 },
      { category: "工资", transactionCount: 1, expense: 0, income: 300, refund: 0, netCashflow: 300 },
    ]);
  });

  it("builds complete ordered month buckets for statistics", () => {
    const data = buildMonthlyCashflowSeries({
      months: ["2026-07", "2026-08"],
      timeZone: "UTC",
      defaultCurrency: "CNY",
      transactions: [transaction("aug", "expense", "8", "2026-08-01T00:00:00Z")],
      convert: (amount) => Number(amount),
    });
    expect(data).toEqual([
      { month: "2026-07", expense: 0, income: 0, refund: 0, netCashflow: 0 },
      { month: "2026-08", expense: 8, income: 0, refund: 0, netCashflow: -8 },
    ]);
  });
});
