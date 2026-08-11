import { describe, expect, it } from "vitest";
import {
  hermesScopesSchema,
  hermesSubscriptionCreateBodySchema,
  hermesSubscriptionDeleteResponseSchema,
  hermesSubscriptionOptionSchema,
  hermesSubscriptionUpdateBodySchema,
  hermesTokenPlainSchema,
  hermesTransactionCreateBodySchema,
} from "./hermes";

describe("Hermes integration contract", () => {
  it("uses a dedicated token namespace", () => {
    expect(hermesTokenPlainSchema.safeParse(`rlh_${"a".repeat(43)}`).success).toBe(true);
    expect(hermesTokenPlainSchema.safeParse(`rlt_${"a".repeat(43)}`).success).toBe(false);
  });

  it("keeps transaction and subscription scopes explicit and unique", () => {
    expect(hermesScopesSchema.parse([
      "transactions:read", "transactions:write", "subscriptions:read", "subscriptions:write",
    ])).toHaveLength(4);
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

  it("keeps Hermes subscription writes smaller than the full web form", () => {
    const body = {
      name: "Fastmail",
      price: "159",
      currency: "USD",
      billingCycle: "annual",
      category: "developer-tools",
      nextBillingDate: "2027-08-11",
    };
    const parsed = hermesSubscriptionCreateBodySchema.parse(body);
    expect(parsed.status).toBe("active");
    expect(parsed.autoRenew).toBe(false);
    expect(parsed.tags).toEqual([]);
    expect(hermesSubscriptionCreateBodySchema.safeParse({ ...body, pinned: true }).success).toBe(false);
    expect(hermesSubscriptionUpdateBodySchema.safeParse({}).success).toBe(false);
    expect(hermesSubscriptionUpdateBodySchema.safeParse({ price: "199" }).success).toBe(true);
  });

  it("uses the common empty success envelope for subscription deletion", () => {
    expect(hermesSubscriptionDeleteResponseSchema.safeParse({ ok: true, data: {} }).success).toBe(true);
    expect(hermesSubscriptionDeleteResponseSchema.safeParse({ ok: true }).success).toBe(false);
  });
});
