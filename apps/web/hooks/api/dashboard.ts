"use client";

import type { RouterContext } from "~/router/context";
import { useQuery } from "@tanstack/react-query";
import { QUERY_TIMES } from "~/lib/query-client";
import { useTRPC } from "~/trpc/client";

/**
 * The home page summary, refreshed by live updates (T8.3) as soon as mail or meetings
 * change, and when the tab comes back into view.
 */
export function dashboardSummaryOptions(trpc: RouterContext["trpc"]) {
  return {
    ...trpc.dashboard.summary.queryOptions(),
    // Refreshed by live updates when mail or meetings change, and on returning to the tab.
    ...QUERY_TIMES.default,
  };
}

export function useDashboardSummary() {
  const trpc = useTRPC();
  return useQuery(dashboardSummaryOptions(trpc));
}
