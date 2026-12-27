"use client";

import { VideoCamera } from "iconoir-react";
import type { CalendarEvent } from "~/hooks/api/calendar";
import { useNow } from "~/hooks/use-now";
import { dateKey } from "~/lib/calendar-dates";
import { cn } from "~/lib/utils";
import { EventPopover, eventTimes, eventTitle, eventTone } from "./event-chip";
import { eventsOn } from "./month-view";
import { dayLabel } from "./week-view";

/**
 * Phones: the same days as a list (a 7-column grid is too narrow to read). A week
 * lists every day; a month lists only the days with something on.
 */
export function AgendaView({
  days,
  events,
  timeZone,
  showEmptyDays,
}: {
  days: string[];
  events: CalendarEvent[];
  timeZone: string;
  showEmptyDays: boolean;
}) {
  const today = dateKey(useNow(60_000), timeZone);
  const rows = days
    .map((day) => ({ day, list: eventsOn(events, day, timeZone) }))
    .filter((r) => showEmptyDays || r.list.length > 0);
  return (
    <ol className="flex flex-col gap-4">
      {rows.map(({ day, list }) => {
        const label = dayLabel(day, { weekday: "long", day: "numeric", month: "long" });
        return (
          <li key={day}>
            <h2
              className={cn(
                "text-label mb-2",
                day === today ? "text-primary-strong font-semibold" : "text-muted-foreground",
              )}
            >
              {label}
              {day === today ? " · Today" : ""}
            </h2>
            {list.length === 0 ? (
              <p className="text-meta text-muted-foreground">Nothing planned</p>
            ) : (
              <ul className="bg-card divide-y rounded-xl border">
                {list.map((e) => {
                  const tone = eventTone(e);
                  return (
                    <li key={e.id} className="flex items-center gap-3 p-3">
                      <EventPopover event={e} timeZone={timeZone}>
                        <button
                          type="button"
                          className="focus-visible:ring-ring/50 flex min-w-0 flex-1 items-start gap-3 rounded-md text-left outline-none focus-visible:ring-[3px]"
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "mt-1 h-8 w-1 shrink-0 rounded-full",
                              tone === "solid" && "bg-primary",
                              tone === "outlined" && "border-primary border border-dashed",
                              tone === "declined" && "bg-border",
                            )}
                          />
                          <span className="flex min-w-0 flex-col">
                            <span
                              className={cn(
                                "text-label truncate",
                                tone === "declined" && "text-muted-foreground line-through",
                              )}
                            >
                              {eventTitle(e)}
                            </span>
                            <span className="text-meta text-muted-foreground truncate">
                              {eventTimes(e, timeZone)}
                              {e.location ? ` · ${e.location}` : ""}
                              {tone === "outlined" ? " · not confirmed" : ""}
                              {tone === "declined" ? " · you declined" : ""}
                            </span>
                          </span>
                        </button>
                      </EventPopover>
                      {e.meetUrl ? (
                        <a
                          href={e.meetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Join Google Meet for ${eventTitle(e)}`}
                          className="hover:bg-accent text-primary-strong focus-visible:ring-ring/50 flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-[3px]"
                        >
                          <VideoCamera aria-hidden />
                        </a>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}
