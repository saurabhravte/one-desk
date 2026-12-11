import { TRPCClientError } from "@repo/trpc/client";
import { describe, expect, it } from "vitest";
import { createQueryClient, QUERY_TIMES, shouldRetry } from "./query-client";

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

  it("retries server errors and network failures once", () => {
    expect(shouldRetry(0, trpcError(500))).toBe(true);
    expect(shouldRetry(1, trpcError(500))).toBe(false);
    expect(shouldRetry(0, new TypeError("Failed to fetch"))).toBe(true);
    expect(shouldRetry(1, new TypeError("Failed to fetch"))).toBe(false);
  });

  it("keeps the per-query timings from the architecture table", () => {
    expect(QUERY_TIMES.mailThread.staleTime).toBe(300_000);
    expect(QUERY_TIMES.account).toEqual({ staleTime: 600_000, gcTime: 3_600_000 });
    expect(QUERY_TIMES.search.staleTime).toBe(0);
  });
});
