"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RouterContext } from "~/router/context";
import { httpStatusOf } from "~/lib/query-client";
import { useTRPC, useTRPCClient } from "~/trpc/client";

/**
 * Where you're signed in (auth.sessions). The route is rate limited as "sensitive",
 * so it isn't refetched on every window focus; a minute old is fresh enough.
 */
export function sessionsOptions(trpc: RouterContext["trpc"]) {
  return {
    ...trpc.auth.sessions.queryOptions(),
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  };
}

export function useSessions() {
  const trpc = useTRPC();
  return useQuery(sessionsOptions(trpc));
}

/**
 * Signs out other devices, one or several, one call each (stops at the first failure).
 * Can't be undone, so the UI confirms first (RULES §7: never act without confirmation).
 */
export function useRevokeSessions() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (sessionIds: string[]) => {
      for (const sessionId of sessionIds) {
        await client.auth.revokeSession.mutate({ sessionId });
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsOptions(trpc).queryKey }),
  });
}

/** Plain words for a failed sign-out (DESIGN §11). */
export function revokeErrorMessage(error: unknown): string {
  return httpStatusOf(error) === 429
    ? "Too many sign-outs in a row. Wait a minute and try again."
    : "We couldn't sign that device out. Try again.";
}
