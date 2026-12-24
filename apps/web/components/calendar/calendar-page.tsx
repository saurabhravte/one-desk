"use client";

import { useNavigate } from "@tanstack/react-router";
import {
  Calendar,
  CloudSync,
  NavArrowLeft,
  NavArrowRight,
  Refresh,
  WarningCircle,
} from "iconoir-react";
import { useEffect, useMemo } from "react";
import { EmptyState } from "~/components/dashboard/dashboard-states";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import {
  useCalendarPreferences,
  useCalendarRange,
  usePrefetchRange,
  useSetCalendarView,
  useSyncRange,
} from "~/hooks/api/calendar";
import { useIsMobile } from "~/hooks/use-mobile";
import {
  dateKey,
  shiftDate,
  viewDays,
  viewRange,
  viewTitle,
  type CalendarView,
} from "~/lib/calendar-dates";
import { AgendaView } from "./agenda-view";
import { MonthView } from "./month-view";
import { WeekView, dayLabel } from "./week-view";

export type CalendarSearch = { view?: CalendarView | undefined; date?: string | undefined };

function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** True when a key press is meant for a field, a menu or a dialog, not the calendar. */
function typingOrOverlay(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest("input, textarea, select, [contenteditable='true']")) return true;
  return Boolean(
    document.querySelector("[role='dialog'], [role='menu'], [data-radix-popper-content-wrapper]"),
  );
}

/**
 * /app/calendar (T4.3–T4.6): week (default) or month, remembered in settings; Today,
 * Previous and Next; keys w / m / t / ← / →. Shows OneDesk's copy at once, then reloads
 * the range from Google (and when the window regains focus); the ranges either side
 * are fetched ahead so moving is instant.
 */
export function CalendarPage({ search }: { search: CalendarSearch }) {
  const navigate = useNavigate();
  const timeZone = browserTimeZone();
  const mobile = useIsMobile();
  const preferences = useCalendarPreferences();
  const setView = useSetCalendarView();
  const today = dateKey(new Date(), timeZone);

  const view: CalendarView = search.view ?? preferences.data?.view ?? "week";
  const date = search.date ?? today;
  const weekStartsOn = preferences.data?.weekStartsOn ?? 1;
  const ready = search.view !== undefined || !preferences.isPending;

  const range = useMemo(
    () => viewRange(view, date, weekStartsOn, timeZone),
    [view, date, weekStartsOn, timeZone],
  );
  const days = useMemo(() => viewDays(view, date, weekStartsOn), [view, date, weekStartsOn]);
  const events = useCalendarRange(range);
  const prefetch = usePrefetchRange();
  const sync = useSyncRange();
  const { mutate: syncRange } = sync;

  useEffect(() => {
    if (!ready) return;
    syncRange(range);
    prefetch(viewRange(view, shiftDate(view, date, -1), weekStartsOn, timeZone));
    prefetch(viewRange(view, shiftDate(view, date, 1), weekStartsOn, timeZone));
    const onFocus = () => syncRange(range);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [ready, range, view, date, weekStartsOn, timeZone, prefetch, syncRange]);

  const go = (next: { view?: CalendarView; date?: string }) =>
    void navigate({
      to: "/calendar",
      search: { view: next.view ?? view, date: next.date ?? date },
    });
  const switchView = (next: CalendarView) => {
    if (next === view) return;
    setView.mutate(next);
    go({ view: next });
  };

  // Keyboard map (DESIGN §Keyboard): w / m / t / ← / →.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typingOrOverlay(e.target)) return;
      if (e.key === "w") switchView("week");
      else if (e.key === "m") switchView("month");
      else if (e.key === "t") go({ date: today });
      else if (e.key === "ArrowLeft") go({ date: shiftDate(view, date, -1) });
      else if (e.key === "ArrowRight") go({ date: shiftDate(view, date, 1) });
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const unit = view === "week" ? "week" : "month";
  const title = viewTitle(view, date, weekStartsOn);
  const syncState = events.data?.sync;
  const weekdays = days.slice(0, 7).map((d) => dayLabel(d, { weekday: "short" }));

  return (
    <div className="flex h-[calc(100dvh-4rem)] min-h-0 w-full flex-col gap-3 p-4 md:p-6">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-h2 mr-auto min-w-0" aria-live="polite">
          {title}
        </h1>
        <Button variant="outline" onClick={() => go({ date: today })}>
          Today
        </Button>
        <div className="flex">
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Previous ${unit}`}
            onClick={() => go({ date: shiftDate(view, date, -1) })}
          >
            <NavArrowLeft aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Next ${unit}`}
            onClick={() => go({ date: shiftDate(view, date, 1) })}
          >
            <NavArrowRight aria-hidden />
          </Button>
        </div>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          aria-label="View"
          value={view}
          onValueChange={(v) => {
            if (v) switchView(v as CalendarView);
          }}
        >
          <ToggleGroupItem value="week" className="px-3">
            Week
          </ToggleGroupItem>
          <ToggleGroupItem value="month" className="px-3">
            Month
          </ToggleGroupItem>
        </ToggleGroup>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Check for changes"
          disabled={sync.isPending || !syncState?.connected}
          onClick={() => syncRange(range)}
        >
          <Refresh aria-hidden className={sync.isPending ? "animate-spin" : undefined} />
        </Button>
      </header>

      {!ready || (events.isPending && !events.data) ? (
        <CalendarSkeleton />
      ) : events.isError && !events.data ? (
        <div role="alert" className="flex flex-col items-start gap-3 p-6">
          <p className="flex items-center gap-2">
            <WarningCircle aria-hidden className="text-destructive" /> We couldn&apos;t load your
            calendar.
          </p>
          <Button variant="outline" onClick={() => void events.refetch()}>
            Try again
          </Button>
        </div>
      ) : syncState && !syncState.connected ? (
        <EmptyState
          Icon={Calendar}
          title="Connect Google Calendar to see your events here"
          help="It takes about a minute. OneDesk never changes anything without you."
          action={{ label: "Connect Google Calendar", to: "/integrations" }}
        />
      ) : (
        <>
          {syncState?.importing ? (
            <p role="status" className="text-meta text-muted-foreground flex items-center gap-2">
              <CloudSync aria-hidden className="size-4" /> Bringing in your calendar… Events appear
              here as they arrive.
            </p>
          ) : events.data && events.data.events.length === 0 ? (
            <p role="status" className="text-meta text-muted-foreground">
              Nothing on your calendar this {unit}.
            </p>
          ) : null}
          {mobile ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <AgendaView
                days={view === "week" ? days : days.filter((d) => d.startsWith(date.slice(0, 7)))}
                events={events.data?.events ?? []}
                timeZone={timeZone}
                showEmptyDays={view === "week"}
              />
            </div>
          ) : view === "week" ? (
            <WeekView days={days} events={events.data?.events ?? []} timeZone={timeZone} />
          ) : (
            <MonthView
              month={date.slice(0, 7)}
              days={days}
              events={events.data?.events ?? []}
              timeZone={timeZone}
              weekdays={weekdays}
              onOpenDay={(day) => go({ view: "week", date: day })}
            />
          )}
        </>
      )}
    </div>
  );
}

function CalendarSkeleton() {
  return (
    <div className="bg-card flex flex-1 flex-col gap-3 rounded-xl border p-4" aria-busy="true">
      <span className="sr-only">Loading your calendar…</span>
      <div className="grid grid-cols-7 gap-2">
        {Array.from({ length: 7 }, (_, i) => (
          <Skeleton key={i} className="h-10" />
        ))}
      </div>
      <Skeleton className="h-full min-h-64 w-full" />
    </div>
  );
}