import { describe, expect, it } from "vitest";
import { hermesSubscriptionOptionSchema, hermesTokenPlainSchema, hermesTransactionCreateBodySchema, hermesScopesSchema } from "./hermes";

describe("Hermes integration contract", () => {
  it("uses a dedicated token namespace", () => {
    expect(hermesTokenPlainSchema.safeParse(`rlh_${"a".repeat(43)}`).success).toBe(true);
    expect(hermesTokenPlainSchema.safeParse(`rlt_${"a".repeat(43)}`).success).toBe(false);
  });

  it("keeps transaction scopes explicit and unique", () => {
    expect(hermesScopesSchema.parse(["transactions:read", "transactions:write"])).toHaveLength(2);
    expect(hermesScopesSchema.safeParse(["transactions:read", "transactions:read"]).success).toBe(false);
    expect(hermesScopesSchema.safeParse(["read"]).success).toBe(false);
  });

  it("requires idempotency and does not accept a caller-controlled source", () => {
    const body = {
      type: "expense", amount: "12.50", currency: "CNY", occurredAt: "2026-08-10T00:00:00Z",
      category: "餐饮", idempotencyKey: "message-123",
    };
    expect(hermesTransactionCreateBodySchema.safeParse(body).success).toBe(true);
    expect(hermesTransactionCreateBodySchema.safeParse({ ...body, source: "bank" }).success).toBe(false);
    expect(hermesTransactionCreateBodySchema.safeParse({ ...body, idempotencyKey: "" }).success).toBe(false);
  });

  it("exposes only the minimal subscription fields needed to link a charge", () => {
    const option = {
      id: "sub-1", name: "Fastmail", price: "159", currency: "USD",
      paymentMethod: "credit_card", nextBillingDate: "2026-09-15", status: "active",
    };
    expect(hermesSubscriptionOptionSchema.safeParse(option).success).toBe(true);
    expect(hermesSubscriptionOptionSchema.safeParse({ ...option, notes: "private" }).success).toBe(false);
  });
});
