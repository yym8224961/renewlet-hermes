import { describe, expect, it } from "vitest";
import { transactionCreateBodySchema, transactionUpdateBodySchema, transactionsListQuerySchema } from "./transactions";

describe("transaction contract", () => {
  const valid = {
    type: "expense",
    amount: "28.50",
    currency: "CNY",
    occurredAt: "2026-08-09T12:00:00.000Z",
    category: "餐饮",
  } as const;

  it("applies safe web defaults", () => {
    expect(transactionCreateBodySchema.parse(valid)).toMatchObject({ source: "web", tags: [] });
  });

  it("rejects invalid money, currency and empty patches", () => {
    expect(transactionCreateBodySchema.safeParse({ ...valid, amount: -1 }).success).toBe(false);
    expect(transactionCreateBodySchema.safeParse({ ...valid, currency: "cny" }).success).toBe(false);
    expect(transactionUpdateBodySchema.safeParse({}).success).toBe(false);
  });

  it("rejects inverted list ranges", () => {
    expect(transactionsListQuerySchema.safeParse({ from: "2026-08-10T00:00:00Z", to: "2026-08-09T00:00:00Z" }).success).toBe(false);
  });
});
