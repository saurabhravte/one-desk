"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { RouterInputs, RouterOutputs } from "@repo/trpc/client";
import { useTRPCClient } from "~/trpc/client";

export type HistoryFilters = Omit<RouterInputs["history"]["list"], "cursor" | "limit">;
export type HistoryPage = RouterOutputs["history"]["list"];
export type HistoryItem = HistoryPage["items"][number];
export type HistoryStats = RouterOutputs["history"]["stats"];
export type HistoryCategory = HistoryItem["category"];

export const HISTORY_PAGE = 25;

/** Undo from History (T7.1): refreshes History and whatever the undo changed. */
export function useHistoryUndo() {
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => client.history.undo.mutate({ id }),
    // Mail, events and settings may all have changed: refetch what's on screen.
    onSettled: () => queryClient.invalidateQueries(),
  });
}
