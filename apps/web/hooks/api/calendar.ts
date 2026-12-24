"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RouterOutputs } from "@repo/trpc/client";
import { useCallback, useMemo } from "react";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { QUERY_TIMES } from "~/lib/query-client";
import type { CalendarView } from "~/lib/calendar-dates";
import { previewEvent } from "~/components/calendar/event-form";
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

// ── writing (T4.2, T4.5, T4.6, T4.7) ───────────────────────────────────────

type EventFields = Parameters<
  ReturnType<typeof useTRPCClient>["calendar"]["createEvent"]["mutate"]
>[0];
type Snapshots = [readonly unknown[], CalendarRange | undefined][];

const ZONE_MARGIN_MS = 14 * 3_600_000;

/** Whether an event belongs in a cached range (all-day events with the zone margin). */
function inRange(event: CalendarEvent, range: Range): boolean {
  const from = Date.parse(range.from);
  const to = Date.parse(range.to);
  const start = Date.parse(event.startAt);
  const end = Date.parse(event.endAt);
  return event.allDay
    ? start < to + ZONE_MARGIN_MS && end > from - ZONE_MARGIN_MS
    : start < to && end > from;
}

function byStart(a: CalendarEvent, b: CalendarEvent): number {
  return a.startAt.localeCompare(b.startAt) || a.endAt.localeCompare(b.endAt);
}

/** Calendar cache helpers shared by the write hooks. */
function useCalendarCache() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMemo(() => {
    const filter = trpc.calendar.range.pathFilter();
    return {
      /** Applies `change` to every cached range at once; returns how to put it back. */
      async patch(change: (events: CalendarEvent[], range: Range) => CalendarEvent[]) {
        await queryClient.cancelQueries(filter);
        const snapshots = queryClient.getQueriesData<CalendarRange>(filter) as Snapshots;
        for (const [key, data] of snapshots) {
          const range = (key[1] as { input?: Range } | undefined)?.input;
          if (!data || !range) continue;
          queryClient.setQueryData<CalendarRange>(key, {
            ...data,
            events: change(data.events, range).sort(byStart),
          });
        }
        return snapshots;
      },
      restore(snapshots: Snapshots | undefined) {
        for (const [key, data] of snapshots ?? []) queryClient.setQueryData(key, data);
      },
      /** Brings ranges, open events and the dashboard back in line with the server. */
      refresh() {
        void queryClient.invalidateQueries(filter);
        void queryClient.invalidateQueries(trpc.calendar.event.pathFilter());
        void queryClient.invalidateQueries(trpc.dashboard.summary.pathFilter());
      },
      /** A toast with Undo; Undo runs `undo`, then says how it went. */
      offerUndo(message: string, undo: () => Promise<unknown>) {
        notify.undo(message, async () => {
          try {
            await undo();
            notify.success("Undone.");
          } catch (error) {
            notify.error(errorMessage(error, "We couldn't undo that. Check your calendar."));
          } finally {
            void queryClient.invalidateQueries(filter);
            void queryClient.invalidateQueries(trpc.dashboard.summary.pathFilter());
          }
        });
      },
    };
  }, [queryClient, trpc]);
}

function people(n: number): string {
  return n === 1 ? "1 person" : `${n} people`;
}

/**
 * Creates an event. It shows on the calendar at once and is taken back if Google
 * refuses; the form shows the error. `quiet`: no toast (used by Undo).
 */
export function useCreateEvent() {
  const client = useTRPCClient();
  const cache = useCalendarCache();
  return useMutation({
    mutationFn: ({ fields }: { fields: EventFields; quiet?: boolean }) =>
      client.calendar.createEvent.mutate(fields),
    onMutate: async ({ fields }) => {
      const preview = previewEvent(crypto.randomUUID(), fields);
      return {
        snapshots: await cache.patch((events, range) =>
          inRange(preview, range) ? [...events, preview] : events,
        ),
      };
    },
    onError: (_error, _vars, context) => cache.restore(context?.snapshots),
    onSuccess: (result, { quiet }) => {
      if (quiet) return;
      cache.offerUndo(
        result.invited
          ? `Event created. Google emailed ${people(result.invited)} an invitation.`
          : "Event created.",
        () =>
          client.calendar.deleteEvent.mutate({
            id: result.event.id,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }),
      );
    },
    onSettled: () => cache.refresh(),
  });
}

/** Changes an event; the chip moves at once. Undo puts the old details back. */
export function useUpdateEvent() {
  const client = useTRPCClient();
  const cache = useCalendarCache();
  return useMutation({
    mutationFn: ({ id, fields }: { id: string; fields: EventFields; quiet?: boolean }) =>
      client.calendar.updateEvent.mutate({ id, fields }),
    onMutate: async ({ id, fields }) => {
      let moved: CalendarEvent | undefined;
      const snapshots = await cache.patch((events, range) => {
        const old = events.find((e) => e.id === id);
        const next = old
          ? { ...old, ...previewEvent(id, fields), meetUrl: fields.meet ? old.meetUrl : null }
          : moved;
        if (next) moved = next;
        const rest = events.filter((e) => e.id !== id);
        return next && inRange(next, range) ? [...rest, next] : rest;
      });
      return { snapshots };
    },
    onError: (_error, _vars, context) => cache.restore(context?.snapshots),
    onSuccess: (result, { id, quiet }) => {
      if (quiet) return;
      cache.offerUndo(
        result.notified
          ? `Event updated. Google emailed ${people(result.notified)}.`
          : "Event updated.",
        () => client.calendar.updateEvent.mutate({ id, fields: result.before }),
      );
    },
    onSettled: () => cache.refresh(),
  });
}

/** Deletes an event; it disappears at once. Undo creates it again. */
export function useDeleteEvent() {
  const client = useTRPCClient();
  const cache = useCalendarCache();
  return useMutation({
    mutationFn: ({ id }: { id: string; quiet?: boolean }) =>
      client.calendar.deleteEvent.mutate({
        id,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    onMutate: async ({ id }) => ({
      snapshots: await cache.patch((events) => events.filter((e) => e.id !== id)),
    }),
    onError: (_error, _vars, context) => cache.restore(context?.snapshots),
    onSuccess: (result, { quiet }) => {
      if (quiet) return;
      cache.offerUndo(
        result.notified
          ? `Event deleted. Google told ${people(result.notified)} it's cancelled.`
          : "Event deleted.",
        () => client.calendar.createEvent.mutate(result.deleted),
      );
    },
    onSettled: () => cache.refresh(),
  });
}