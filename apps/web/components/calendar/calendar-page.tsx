"use client";

import { useNavigate } from "@tanstack/react-router";
import {
  Calendar,
  CloudSync,
  NavArrowLeft,
  NavArrowRight,
  Plus,
  Refresh,
  WarningCircle,
} from "iconoir-react";
import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "~/components/dashboard/dashboard-states";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet";
import { Skeleton } from "~/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import {
  useCalendarPreferences,
  useCalendarRange,
  useCreateEvent,
  useDeleteEvent,
  usePrefetchRange,
  useSetCalendarView,
  useSyncRange,
  useUpdateEvent,
  type CalendarEvent,
} from "~/hooks/api/calendar";
import { useIsMobile } from "~/hooks/use-mobile";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import {
  dateKey,
  shiftDate,
  viewDays,
  viewRange,
  viewTitle,
  type CalendarView,
} from "~/lib/calendar-dates";
import { AgendaView } from "./agenda-view";
import { CalendarActionsContext, type CalendarActions } from "./calendar-actions";
import { eventTitle } from "./event-chip";
import { EventEditor } from "./event-editor";
import { draftAt, draftForDay, draftFromEvent, type EventDraft } from "./event-form";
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
 * /app/calendar (T4.3–T4.7): week (default) or month, remembered in settings; Today,
 * Previous and Next; keys w / m / t / n / ← / →. Shows OneDesk's copy at once, then
 * reloads the range from Google (and when the window regains focus); the ranges either
 * side are fetched ahead so moving is instant. Click an empty slot for a quick event,
 * New event (or n) for the full form; events change on screen at once, with Undo.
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
  const createEvent = useCreateEvent();
  const updateEvent = useUpdateEvent();
  const deleteEvent = useDeleteEvent();
  /** Quick-create popover on the grid. */
  const [slot, setSlot] = useState<{ day: string; minutes: number } | null>(null);
  /** The full form: a new event (id null) or one being edited. */
  const [sheet, setSheet] = useState<{
    id: string | null;
    draft: EventDraft;
    recurring: boolean;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<CalendarEvent | null>(null);

  const newEvent = () =>
    setSheet({ id: null, draft: draftForDay(date, new Date(), timeZone), recurring: false });
  const actions: CalendarActions = useMemo(
    () => ({
      edit: (event, detail) =>
        setSheet({
          id: event.id,
          draft: draftFromEvent(event, detail, timeZone),
          recurring: event.recurring,
        }),
      remove: (event) => setConfirmDelete(event),
    }),
    [timeZone],
  );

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
      else if (e.key === "n") newEvent();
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

  const quick = slot ? (
    <EventEditor
      key={`${slot.day}-${slot.minutes}`}
      initial={draftAt(slot.day, slot.minutes)}
      variant="quick"
      isNew
      timeZone={timeZone}
      onSave={async (fields) => {
        await createEvent.mutateAsync({ fields });
        setSlot(null);
      }}
      onCancel={() => setSlot(null)}
      onMoreOptions={(draft) => {
        setSlot(null);
        setSheet({ id: null, draft, recurring: false });
      }}
    />
  ) : null;

  return (
    <div className="flex h-[calc(100dvh-4rem)] min-h-0 w-full flex-col gap-3 p-4 md:p-6">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-h2 mr-auto min-w-0" aria-live="polite">
          {title}
        </h1>
        <Button onClick={newEvent} disabled={syncState?.connected === false}>
          <Plus aria-hidden />
          New event
        </Button>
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
          <CalendarActionsContext.Provider value={actions}>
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
              <WeekView
                days={days}
                events={events.data?.events ?? []}
                timeZone={timeZone}
                onCreateAt={(day, minutes) => setSlot({ day, minutes })}
                slot={slot}
                slotContent={quick}
                onSlotClose={() => setSlot(null)}
              />
            ) : (
              <MonthView
                month={date.slice(0, 7)}
                days={days}
                events={events.data?.events ?? []}
                timeZone={timeZone}
                weekdays={weekdays}
                onOpenDay={(day) => go({ view: "week", date: day })}
                onCreateOn={(day) => setSlot({ day, minutes: 9 * 60 })}
                slotDay={slot?.day ?? null}
                slotContent={quick}
                onSlotClose={() => setSlot(null)}
              />
            )}
          </CalendarActionsContext.Provider>
        </>
      )}

      <Sheet open={sheet !== null} onOpenChange={(open) => !open && setSheet(null)}>
        <SheetContent
          side={mobile ? "bottom" : "right"}
          className="max-h-dvh overflow-y-auto sm:max-w-md"
        >
          <SheetHeader>
            <SheetTitle>{sheet?.id ? "Edit event" : "New event"}</SheetTitle>
            <SheetDescription>
              {sheet?.recurring
                ? "This is one occurrence of a repeating event; changes apply to it alone."
                : "On your Google Calendar."}
            </SheetDescription>
          </SheetHeader>
          {sheet ? (
            <div className="px-4 pb-6">
              <EventEditor
                initial={sheet.draft}
                variant="full"
                isNew={sheet.id === null}
                timeZone={timeZone}
                onSave={async (fields) => {
                  if (sheet.id) await updateEvent.mutateAsync({ id: sheet.id, fields });
                  else await createEvent.mutateAsync({ fields });
                  setSheet(null);
                }}
                onCancel={() => setSheet(null)}
              />
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      <AlertDialog
        open={confirmDelete !== null}
        onOpenChange={(open) => !open && setConfirmDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmDelete?.isOrganizer === false
                ? `Remove “${confirmDelete ? eventTitle(confirmDelete) : ""}” from your calendar?`
                : `Delete “${confirmDelete ? eventTitle(confirmDelete) : ""}”?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDelete?.isOrganizer === false
                ? "The organiser isn't emailed. You can undo this for a few seconds."
                : confirmDelete && confirmDelete.attendeeCount > 0
                  ? `Google will email the ${confirmDelete.attendeeCount === 1 ? "guest" : `${confirmDelete.attendeeCount} guests`} that it's cancelled.`
                  : "You can undo this for a few seconds."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const event = confirmDelete;
                if (!event) return;
                deleteEvent.mutate(
                  { id: event.id },
                  {
                    onError: (error) =>
                      notify.error(errorMessage(error, "We couldn't delete the event. Try again.")),
                  },
                );
              }}
            >
              {confirmDelete?.isOrganizer === false ? "Remove" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
