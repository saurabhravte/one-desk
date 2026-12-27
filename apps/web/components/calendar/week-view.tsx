"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Popover, PopoverAnchor, PopoverContent } from "~/components/ui/popover";
import type { CalendarEvent } from "~/hooks/api/calendar";
import { useNow } from "~/hooks/use-now";
import { allDayKeys, dateKey, layoutDay, minutesInto, onDay } from "~/lib/calendar-dates";
import { cn } from "~/lib/utils";
import { EventChip } from "./event-chip";

/** Height of one hour in the grid. */
const HOUR_PX = 48;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
/** All-day events shown per day before "+N more". */
const ALL_DAY_ROWS = 2;

export function dayLabel(key: string, options: Intl.DateTimeFormatOptions, locale?: string) {
  return new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options }).format(
    new Date(`${key}T00:00:00Z`),
  );
}

function hourLabel(hour: number): string {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(2026, 0, 1, hour)),
  );
}

/**
 * The 7-day grid (T4.3): an all-day row, then 24 hours with each day's events placed
 * by time (overlapping events side by side) and a line at the current time. Each day
 * is its own labelled list, so screen readers can go day by day.
 */
export function WeekView({
  days,
  events,
  timeZone,
  onCreateAt,
  slot = null,
  slotContent,
  onSlotClose,
}: {
  days: string[];
  events: CalendarEvent[];
  timeZone: string;
  /** Clicking an empty part of a day: a new event there, on the half hour. */
  onCreateAt?: (day: string, minutes: number) => void;
  /** Where the quick-create popover opens, and what it holds. */
  slot?: { day: string; minutes: number } | null;
  slotContent?: ReactNode;
  onSlotClose?: () => void;
}) {
  const now = useNow(60_000);
  const today = dateKey(now, timeZone);
  const scroller = useRef<HTMLDivElement>(null);

  const allDay = events.filter((e) => e.allDay);
  const timed = events.filter((e) => !e.allDay);

  // Open at 07:00, or earlier when the week has something earlier.
  const firstHour = Math.min(
    7,
    ...timed.flatMap((e) =>
      days
        .filter((d) => onDay(e, d, timeZone))
        .map((d) => minutesInto(d, new Date(e.startAt), timeZone) / 60),
    ),
  );
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = Math.max(0, Math.floor(firstHour) - 0.5) * HOUR_PX;
    // Only when the week changes, not every time events refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days[0]]);

  return (
    <div className="bg-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      {/* Day headings and all-day events */}
      <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b">
        <div aria-hidden />
        {days.map((day) => {
          const isToday = day === today;
          const dayAllDay = allDay.filter((e) => allDayKeys(e.startAt, e.endAt).includes(day));
          return (
            <div key={day} className="flex min-w-0 flex-col gap-1 border-l px-1 py-2">
              <p className="flex flex-col items-center" aria-hidden>
                <span className="text-meta text-muted-foreground">
                  {dayLabel(day, { weekday: "short" })}
                </span>
                <span
                  className={cn(
                    "text-label flex size-8 items-center justify-center rounded-full",
                    isToday && "bg-primary text-primary-foreground font-semibold",
                  )}
                >
                  {dayLabel(day, { day: "numeric" })}
                </span>
              </p>
              {dayAllDay.length > 0 ? (
                <ul
                  aria-label={`All day, ${dayLabel(day, { weekday: "long", day: "numeric", month: "long" })}`}
                >
                  {dayAllDay.slice(0, ALL_DAY_ROWS).map((e) => (
                    <li key={e.id} className="mb-0.5">
                      <EventChip event={e} timeZone={timeZone} compact />
                    </li>
                  ))}
                  {dayAllDay.length > ALL_DAY_ROWS ? (
                    <li className="text-meta text-muted-foreground px-1.5">
                      +{dayAllDay.length - ALL_DAY_ROWS} more
                    </li>
                  ) : null}
                </ul>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* Hours */}
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" data-testid="week-scroller">
        <div
          className="relative grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]"
          style={{ height: 24 * HOUR_PX }}
        >
          <div aria-hidden className="relative">
            {HOURS.slice(1).map((h) => (
              <span
                key={h}
                className="text-meta text-muted-foreground absolute right-2 -translate-y-1/2"
                style={{ top: h * HOUR_PX }}
              >
                {hourLabel(h)}
              </span>
            ))}
          </div>
          {days.map((day) => {
            const placed = layoutDay(
              timed.filter((e) => onDay(e, day, timeZone)),
              day,
              timeZone,
            );
            const label = dayLabel(day, { weekday: "long", day: "numeric", month: "long" });
            return (
              <section
                key={day}
                aria-label={day === today ? `${label}, today` : label}
                className={cn("relative border-l", onCreateAt && "cursor-cell")}
                onClick={(e) => {
                  if (!onCreateAt || e.target !== e.currentTarget) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const height = rect.height || 24 * HOUR_PX;
                  const halfHours = Math.floor(((e.clientY - rect.top) / height) * 48);
                  onCreateAt(day, Math.min(47, Math.max(0, halfHours)) * 30);
                }}
              >
                {HOURS.slice(1).map((h) => (
                  <div
                    key={h}
                    aria-hidden
                    className="border-border/60 pointer-events-none absolute inset-x-0 border-t"
                    style={{ top: h * HOUR_PX }}
                  />
                ))}
                {placed.length > 0 ? (
                  <ul aria-label={`Events, ${label}`}>
                    {placed.map(({ item, top, height, column, columns }) => (
                      <li
                        key={item.id}
                        className="absolute px-0.5"
                        style={{
                          top: `${top}%`,
                          height: `${height}%`,
                          left: `${(column / columns) * 100}%`,
                          width: `${100 / columns}%`,
                        }}
                      >
                        <EventChip
                          event={item}
                          timeZone={timeZone}
                          compact={height < (40 / (24 * HOUR_PX)) * 100}
                          className={cn("h-full", height < (24 / (24 * HOUR_PX)) * 100 && "py-0")}
                        />
                      </li>
                    ))}
                  </ul>
                ) : null}
                {slot?.day === day ? (
                  <Popover
                    open
                    onOpenChange={(open) => {
                      if (!open) onSlotClose?.();
                    }}
                  >
                    <PopoverAnchor asChild>
                      <div
                        aria-hidden
                        className="bg-primary/15 border-primary pointer-events-none absolute inset-x-0.5 z-20 rounded-md border"
                        style={{
                          top: `${(slot.minutes / (24 * 60)) * 100}%`,
                          height: `${(30 / (24 * 60)) * 100}%`,
                        }}
                      />
                    </PopoverAnchor>
                    <PopoverContent
                      side="right"
                      align="start"
                      className="w-88 max-w-[calc(100vw-2rem)]"
                    >
                      {slotContent}
                    </PopoverContent>
                  </Popover>
                ) : null}
                {day === today ? (
                  <div
                    aria-hidden
                    data-testid="now-line"
                    className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-destructive"
                    style={{ top: `${(minutesInto(day, now, timeZone) / (24 * 60)) * 100}%` }}
                  >
                    <span className="bg-destructive absolute -top-1.25 -left-1 size-2 rounded-full" />
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
