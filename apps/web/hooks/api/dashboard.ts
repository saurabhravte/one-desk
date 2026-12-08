"use client";

import type { RouterContext } from "~/router/context";
import { useQuery } from "@tanstack/react-query";
import { QUERY_TIMES } from "~/lib/query-client";
import { useTRPC } from "~/trpc/client";

/**
 * The home page summary. Refreshed every 5 minutes so the greeting follows the clock;
 * realtime updates (Phase 8) will refresh it as soon as mail or meetings change.
 */
export function dashboardSummaryOptions(trpc: RouterContext["trpc"]) {
  return {
    ...trpc.dashboard.summary.queryOptions(),
    ...QUERY_TIMES.default,
    refetchInterval: 5 * 60_000,
  };
}

export function useDashboardSummary() {
  const trpc = useTRPC();
  return useQuery(dashboardSummaryOptions(trpc));
}
