"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RouterOutputs } from "@repo/trpc/client";
import { useCallback } from "react";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { QUERY_TIMES } from "~/lib/query-client";
import type { CalendarView } from "~/lib/calendar-dates";
import type { RouterContext } from "~/router/context";
import { useTRPC, useTRPCClient } from "~/trpc/client";

export type CalendarRange = RouterOutputs["calendar"]["range"];
export type CalendarEvent = CalendarRange["events"][number];
export type CalendarEventDetail = RouterOutputs["calendar"]["event"];
export type CalendarPreferences = RouterOutputs["calendar"]["preferences"];
export type Range = { from: string; to: string };

type Trpc = RouterContext["trpc"];

/** How often a range re-checks while the first import is still running. */
export const IMPORTING_POLL_MS = 5_000;

export function rangeOptions(trpc: Trpc, range: Range) {
  return {
    ...trpc.calendar.range.queryOptions(range),
    ...QUERY_TIMES.calendarRange,
    refetchInterval: (query: { state: { data: CalendarRange | undefined } }) =>
      query.state.data?.sync.importing ? IMPORTING_POLL_MS : false,
  };
}

/** Events in a range, from OneDesk's copy; the previous range stays on screen while moving. */
export function useCalendarRange(range: Range) {
  const trpc = useTRPC();
  return useQuery({ ...rangeOptions(trpc, range), placeholderData: (previous) => previous });
}

/** Warms the ranges either side, so Previous / Next are instant (T4.6). */
export function usePrefetchRange() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useCallback(
    (range: Range) => void queryClient.prefetchQuery(rangeOptions(trpc, range)),
    [queryClient, trpc],
  );
}

/** Reads a range again from Google; refreshes what's shown when anything changed. */
export function useSyncRange() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (range: Range) => client.calendar.sync.mutate(range),
    onSuccess: (result) => {
      if (result.changed > 0 || result.importStarted) {
        void queryClient.invalidateQueries(trpc.calendar.range.pathFilter());
        void queryClient.invalidateQueries(trpc.calendar.event.pathFilter());
        void queryClient.invalidateQueries(trpc.dashboard.summary.pathFilter());
      }
    },
  });
}

export function useCalendarEvent(id: string | null) {
  const trpc = useTRPC();
  return useQuery({
    ...trpc.calendar.event.queryOptions({ id: id ?? "" }),
    ...QUERY_TIMES.calendarRange,
    enabled: id !== null,
  });
}

export function useCalendarPreferences() {
  const trpc = useTRPC();
  return useQuery({ ...trpc.calendar.preferences.queryOptions(), ...QUERY_TIMES.account });
}

/** Week or month, remembered on every device; the switch happens at once (T4.4). */
export function useSetCalendarView() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  const key = trpc.calendar.preferences.queryKey();
  return useMutation({
    mutationFn: (view: CalendarView) => client.calendar.setView.mutate({ view }),
    onMutate: async (view) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<CalendarPreferences>(key);
      if (before) queryClient.setQueryData<CalendarPreferences>(key, { ...before, view });
      return { before };
    },
    onError: (error, _view, context) => {
      if (context?.before) queryClient.setQueryData(key, context.before);
      notify.error(errorMessage(error, "We couldn't save that. Try again."));
    },
  });
}