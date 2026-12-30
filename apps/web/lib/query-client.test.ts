import { TRPCClientError } from "@repo/trpc/client";
import { describe, expect, it } from "vitest";
import {
  createQueryClient,
  NETWORK_RETRIES,
  QUERY_TIMES,
  retryDelay,
  retryPolicy,
  shouldRetry,
} from "./query-client";

function trpcError(httpStatus: number) {
  return new TRPCClientError("failed", {
    result: { error: { code: -32000, message: "failed", data: { code: "X", httpStatus } } },
  } as never);
}

describe("React Query defaults (ARCHITECTURE §6)", () => {
  it("uses 30 s stale / 10 min cache, refetch on focus, no mutation retries", () => {
    const defaults = createQueryClient().getDefaultOptions();
    expect(defaults.queries?.staleTime).toBe(30_000);
    expect(defaults.queries?.gcTime).toBe(600_000);
    expect(defaults.queries?.refetchOnWindowFocus).toBe(true);
    expect(defaults.mutations?.retry).toBe(false);
  });

  it("never retries 4xx errors", () => {
    for (const status of [400, 401, 403, 404, 409, 429])
      expect(shouldRetry(0, trpcError(status))).toBe(false);
  });

  it("retries server errors once", () => {
    expect(shouldRetry(0, trpcError(500))).toBe(true);
    expect(shouldRetry(1, trpcError(500))).toBe(false);
  });

  it("outside production, retries a network failure once so setup problems show fast", () => {
    expect(NETWORK_RETRIES).toBe(1);
    expect(shouldRetry(0, new TypeError("Failed to fetch"))).toBe(true);
    expect(shouldRetry(1, new TypeError("Failed to fetch"))).toBe(false);
  });

  it("keeps retrying a network failure for about a minute while a sleeping API wakes", () => {
    const production = retryPolicy(12);
    expect(production(11, new TypeError("Failed to fetch"))).toBe(true);
    expect(production(12, new TypeError("Failed to fetch"))).toBe(false);
    // Server errors and 4xx are unchanged.
    expect(production(1, trpcError(500))).toBe(false);
    expect(production(0, trpcError(401))).toBe(false);
    // 12 retries, 5 s apart.
    expect(retryDelay(3, new TypeError("Failed to fetch"))).toBe(5_000);
    expect(12 * retryDelay(0, new TypeError("Failed to fetch"))).toBe(60_000);
  });

  it("backs off between server-error retries", () => {
    expect(retryDelay(0, trpcError(500))).toBe(1_000);
    expect(retryDelay(2, trpcError(500))).toBe(4_000);
    expect(retryDelay(10, trpcError(500))).toBe(30_000);
    expect(createQueryClient().getDefaultOptions().queries?.retryDelay).toBe(retryDelay);
  });

  it("keeps the per-query timings from the architecture table", () => {
    expect(QUERY_TIMES.mailThread.staleTime).toBe(300_000);
    expect(QUERY_TIMES.account).toEqual({ staleTime: 600_000, gcTime: 3_600_000 });
    expect(QUERY_TIMES.search.staleTime).toBe(0);
  });
});
