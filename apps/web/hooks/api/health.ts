"use client";

import { useQuery } from "@tanstack/react-query";
import { useTRPC } from "~/trpc/client";

/** Is the OneDesk API reachable? Public; refreshed every minute while visible. */
export function useHealth() {
  const trpc = useTRPC();
  return useQuery({
    ...trpc.health.getHealth.queryOptions(),
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
}
