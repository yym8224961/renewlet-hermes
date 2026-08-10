import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HermesToken } from "@/lib/api/schemas/hermes";
import { publicApiService } from "@/services/public-api-service";
import { useCreatePublicApiToken, useDeletePublicApiToken } from "./use-public-api-tokens";

vi.mock("@/services/public-api-service", () => ({
  publicApiService: {
    listTokens: vi.fn(),
    createToken: vi.fn(),
    deleteToken: vi.fn(),
  },
}));

const QUERY_KEY = ["hermes-tokens"] as const;

function token(overrides: Partial<HermesToken> = {}): HermesToken {
  return {
    id: "tok_telegram",
    name: "Telegram Bot",
    tokenPrefix: "rlh_telegram",
    scopes: ["transactions:read", "transactions:write"],
    createdAt: "2026-06-20T00:00:00Z",
    lastUsedAt: null,
    ...overrides,
  };
}

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe("use-public-api-tokens", () => {
  afterEach(() => {
    vi.mocked(publicApiService.createToken).mockReset();
    vi.mocked(publicApiService.deleteToken).mockReset();
  });

  it("adds created token metadata to cache without storing plainToken", async () => {
    const queryClient = createQueryClient();
    const existing = token();
    const created = token({ id: "tok_shortcuts", name: "Shortcuts", tokenPrefix: "rlh_short" });
    queryClient.setQueryData<HermesToken[]>(QUERY_KEY, [existing]);
    vi.mocked(publicApiService.createToken).mockResolvedValue({
      token: created,
      plainToken: "rlh_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNO12",
    });

    const { result } = renderHook(() => useCreatePublicApiToken(), { wrapper: createWrapper(queryClient) });

    await act(async () => {
      await result.current.mutateAsync("Shortcuts");
    });

    expect(queryClient.getQueryData<HermesToken[]>(QUERY_KEY)).toEqual([created, existing]);
    expect(JSON.stringify(queryClient.getQueryData(QUERY_KEY))).not.toContain("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNO12");
  });

  it("removes deleted token from cache", async () => {
    const queryClient = createQueryClient();
    const deleted = token();
    const kept = token({ id: "tok_shortcuts", name: "Shortcuts", tokenPrefix: "rlh_short" });
    queryClient.setQueryData<HermesToken[]>(QUERY_KEY, [deleted, kept]);
    vi.mocked(publicApiService.deleteToken).mockResolvedValue(undefined);

    const { result } = renderHook(() => useDeletePublicApiToken(), { wrapper: createWrapper(queryClient) });

    await act(async () => {
      await result.current.mutateAsync(deleted.id);
    });

    expect(publicApiService.deleteToken).toHaveBeenCalledWith("tok_telegram");
    expect(queryClient.getQueryData<HermesToken[]>(QUERY_KEY)).toEqual([kept]);
  });
});
