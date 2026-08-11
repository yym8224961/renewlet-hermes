import { describe, expect, it } from "vitest";
import type { ApiTransaction } from "@renewlet/shared/schemas/transactions";
import { buildMonthlyCashflowSeries, buildMonthlyLedgerModel, instantLocalDate } from "./monthly-ledger-model";

function transaction(id: string, type: ApiTransaction["type"], amount: string, occurredAt: string): ApiTransaction {
  return {
    id, type, amount, currency: "CNY", occurredAt, category: "test", merchant: null,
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
