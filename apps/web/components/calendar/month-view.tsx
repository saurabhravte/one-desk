"use client";

import type { ReactNode } from "react";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "~/components/ui/popover";
import type { CalendarEvent } from "~/hooks/api/calendar";
import { useNow } from "~/hooks/use-now";
import { allDayKeys, dateKey, onDay } from "~/lib/calendar-dates";
import { cn } from "~/lib/utils";
import { EventChip } from "./event-chip";
import { dayLabel } from "./week-view";

/** Events shown in a day cell before "+N more". */
const CELL_ROWS = 3;

/** The events on one local day: all-day first, then by start time. */
export function eventsOn(events: CalendarEvent[], day: string, timeZone: string) {
  return events.filter((e) =>
    e.allDay ? allDayKeys(e.startAt, e.endAt).includes(day) : onDay(e, day, timeZone),
  );
}

/**
 * The month grid (T4.4): six weeks, the month's own days in full colour. Each day
 * shows up to three events and "+N more"; its number opens that week.
 */
export function MonthView({
  month,
  days,
  events,
  timeZone,
  weekdays,
  onOpenDay,
  onCreateOn,
  slotDay = null,
  slotContent,
  onSlotClose,
}: {
  /** "YYYY-MM" of the month shown. */
  month: string;
  days: string[];
  events: CalendarEvent[];
  timeZone: string;
  weekdays: string[];
  onOpenDay: (day: string) => void;
  /** Clicking an empty part of a day: a new event that day. */
  onCreateOn?: (day: string) => void;
  slotDay?: string | null;
  slotContent?: ReactNode;
  onSlotClose?: () => void;
}) {
  const today = dateKey(useNow(60_000), timeZone);
  return (
    <div className="bg-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      <div aria-hidden className="grid grid-cols-7 border-b">
        {weekdays.map((w) => (
          <p key={w} className="text-meta text-muted-foreground px-2 py-2 text-center">
            {w}
          </p>
        ))}
      </div>
      <ol className="grid min-h-0 flex-1 auto-rows-fr grid-cols-7 overflow-y-auto">
        {days.map((day) => {
          const inMonth = day.startsWith(month);
          const list = eventsOn(events, day, timeZone);
          const label = dayLabel(day, { weekday: "long", day: "numeric", month: "long" });
          return (
            <li
              key={day}
              className={cn(
                "relative flex min-h-24 min-w-0 flex-col gap-0.5 border-r border-b p-1",
                !inMonth && "bg-muted/40",
                onCreateOn && "cursor-cell",
              )}
              onClick={(e) => {
                if (onCreateOn && e.target === e.currentTarget) onCreateOn(day);
              }}
            >
              {slotDay === day ? (
                <Popover
                  open
                  onOpenChange={(open) => {
                    if (!open) onSlotClose?.();
                  }}
                >
                  <PopoverAnchor asChild>
                    <div
                      aria-hidden
                      className="border-primary bg-primary/10 pointer-events-none absolute inset-0 rounded-sm border"
                    />
                  </PopoverAnchor>
                  <PopoverContent align="start" className="w-88 max-w-[calc(100vw-2rem)]">
                    {slotContent}
                  </PopoverContent>
                </Popover>
              ) : null}
              <button
                type="button"
                onClick={() => onOpenDay(day)}
                aria-label={`Open the week of ${label}${day === today ? ", today" : ""}`}
                className={cn(
                  "text-meta focus-visible:ring-ring/50 hover:bg-accent flex size-7 items-center justify-center self-start rounded-full outline-none focus-visible:ring-[3px]",
                  !inMonth && "text-muted-foreground",
                  day === today &&
                    "bg-primary text-primary-foreground hover:bg-primary font-semibold",
                )}
              >
                {dayLabel(day, { day: "numeric" })}
              </button>
              {list.length > 0 ? (
                <ul className="flex min-w-0 flex-col gap-0.5">
                  {list.slice(0, CELL_ROWS).map((e) => (
                    <li key={e.id}>
                      <EventChip event={e} timeZone={timeZone} compact showTime />
                    </li>
                  ))}
                </ul>
              ) : null}
              {list.length > CELL_ROWS ? (
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="text-meta text-muted-foreground hover:text-foreground self-start px-1.5"
                    >
                      +{list.length - CELL_ROWS} more
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-64">
                    <p className="text-label mb-2">{label}</p>
                    <ul className="flex flex-col gap-1">
                      {list.map((e) => (
                        <li key={e.id}>
                          <EventChip event={e} timeZone={timeZone} compact showTime />
                        </li>
                      ))}
                    </ul>
                  </PopoverContent>
                </Popover>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
