import { beforeEach, describe, expect, it, vi } from "vitest";
import { transactionService } from "./transaction-service";

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock("@/lib/api-client", () => ({ apiFetch: mocks.apiFetch }));

beforeEach(() => mocks.apiFetch.mockReset());

describe("transactionService", () => {
  it("requests only transactions linked to the selected subscription", async () => {
    mocks.apiFetch.mockResolvedValue({ transactions: [], nextCursor: null, total: 0 });

    await transactionService.list({ subscriptionId: "sub linked/1" });

    expect(mocks.apiFetch).toHaveBeenCalledWith(
      "/api/app/transactions?limit=100&subscriptionId=sub+linked%2F1",
      expect.anything(),
    );
  });

  it("keeps the subscription relation in a created actual charge", async () => {
    const transaction = {
      id: "txn-1",
      type: "expense",
      amount: "159",
      currency: "USD",
      occurredAt: "2026-05-16T08:30:00.000Z",
      category: "developer-tools",
      merchant: "Fastmail",
      paymentMethod: "credit_card",
      subscriptionId: "sub-1",
      note: null,
      tags: ["subscription-charge"],
      source: "web",
      sourceRef: null,
      idempotencyKey: null,
      createdAt: "2026-05-16T08:30:00.000Z",
      updatedAt: "2026-05-16T08:30:00.000Z",
    } as const;
    mocks.apiFetch.mockResolvedValue({ transaction });

    await transactionService.create({
      type: "expense",
      amount: "159",
      currency: "USD",
      occurredAt: "2026-05-16T08:30:00.000Z",
      category: "developer-tools",
      merchant: "Fastmail",
      paymentMethod: "credit_card",
      subscriptionId: "sub-1",
      note: null,
      tags: ["subscription-charge"],
      source: "web",
      sourceRef: null,
      idempotencyKey: null,
    });

    const requestInit = mocks.apiFetch.mock.calls[0]?.[2] as RequestInit | undefined;
    expect(requestInit?.method).toBe("POST");
    expect(String(requestInit?.body)).toContain('"subscriptionId":"sub-1"');
  });
});
