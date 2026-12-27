"use client";

import { useQuery } from "@tanstack/react-query";
import { useTRPC } from "~/trpc/client";

/** Is the OneDesk API reachable? Public; checked again when the tab comes back into view. */
export function useHealth() {
  const trpc = useTRPC();
  return useQuery({
    ...trpc.health.getHealth.queryOptions(),
    staleTime: 60_000,
  });
}
