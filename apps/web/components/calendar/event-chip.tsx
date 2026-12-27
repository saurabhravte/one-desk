"use client";

import {
  Clock,
  EditPencil,
  Trash,
  Group,
  MapPin,
  OpenNewWindow,
  Repeat,
  VideoCamera,
  WarningCircle,
} from "iconoir-react";
import { useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "~/components/ui/popover";
import { Skeleton } from "~/components/ui/skeleton";
import { useCalendarEvent, type CalendarEvent } from "~/hooks/api/calendar";
import { formatTime } from "~/lib/format";
import { useCalendarActions } from "./calendar-actions";
import { cn } from "~/lib/utils";

/** "(No title)" stands in for an empty title everywhere. */
export function eventTitle(event: { title: string }): string {
  return event.title.trim() || "(No title)";
}

/** Solid when you're going, outlined while undecided, struck through when declined (DESIGN §5). */
export function eventTone(event: CalendarEvent): "solid" | "outlined" | "declined" {
  if (event.myResponse === "declined") return "declined";
  if (
    event.status === "tentative" ||
    event.myResponse === "tentative" ||
    event.myResponse === "needs_action"
  ) {
    return "outlined";
  }
  return "solid";
}

const TONE_CLASS = {
  solid: "bg-chip-primary text-foreground border-l-[3px] border-primary",
  outlined: "bg-card text-foreground border border-dashed border-primary",
  declined: "bg-card text-muted-foreground border border-border line-through",
} as const;

/** Words for screen readers, said after the title. */
const TONE_WORDS = {
  solid: "",
  outlined: ", not confirmed",
  declined: ", you declined",
} as const;

/** "09:00 – 09:30", or "All day". */
export function eventTimes(event: CalendarEvent, timeZone: string): string {
  if (event.allDay) return "All day";
  return `${formatTime(event.startAt, timeZone)} – ${formatTime(event.endAt, timeZone)}`;
}

/**
 * One event as a button; clicking opens its details. `compact`: one line (month
 * grid, all-day row); otherwise title and times stacked (week grid).
 */
export function EventChip({
  event,
  timeZone,
  compact = false,
  showTime = false,
  className,
  style,
}: {
  event: CalendarEvent;
  timeZone: string;
  compact?: boolean;
  showTime?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const tone = eventTone(event);
  const title = eventTitle(event);
  const times = eventTimes(event, timeZone);
  return (
    <EventPopover event={event} timeZone={timeZone}>
      <button
        type="button"
        style={style}
        className={cn(
          "text-meta focus-visible:ring-ring/50 flex w-full min-w-0 overflow-hidden rounded-md px-1.5 text-left outline-none focus-visible:ring-[3px]",
          compact ? "items-center gap-1 py-0.5" : "flex-col py-1",
          TONE_CLASS[tone],
          className,
        )}
      >
        {compact ? (
          <span className="truncate">
            {showTime && !event.allDay ? (
              <span className="text-muted-foreground mr-1 no-underline">
                {formatTime(event.startAt, timeZone)}
              </span>
            ) : null}
            {title}
          </span>
        ) : (
          <>
            <span className="truncate font-semibold">{title}</span>
            <span className="text-muted-foreground truncate">{times}</span>
          </>
        )}
        <span className="sr-only">
          {compact ? `, ${times}` : ""}
          {TONE_WORDS[tone]}
        </span>
      </button>
    </EventPopover>
  );
}

/** Opens the event's details next to whatever it wraps. */
export function EventPopover({
  event,
  timeZone,
  children,
}: {
  event: CalendarEvent;
  timeZone: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)]">
        {open ? (
          <EventDetails event={event} timeZone={timeZone} onDone={() => setOpen(false)} />
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

const RESPONSE_WORDS = {
  accepted: "Going",
  tentative: "Maybe",
  declined: "Not going",
  needs_action: "Hasn't answered",
} as const;

function longDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(iso));
}

/** The event's details: when, where, Meet link, guests and notes. */
export function EventDetails({
  event,
  timeZone,
  onDone,
}: {
  event: CalendarEvent;
  timeZone: string;
  /** Closes the details (after Edit or Delete). */
  onDone?: () => void;
}) {
  const detail = useCalendarEvent(event.id);
  const actions = useCalendarActions();
  // All-day events are dates: show them as UTC dates, never shifted into a zone.
  const dayZone = event.allDay ? "UTC" : timeZone;
  return (
    <div className="flex flex-col gap-3" aria-label="Event details" role="group">
      <h2 className={cn("text-h3", eventTone(event) === "declined" && "line-through")}>
        {eventTitle(event)}
      </h2>
      <p className="text-meta text-muted-foreground flex items-start gap-2">
        <Clock aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>
          {longDate(event.startAt, dayZone)}
          <br />
          {eventTimes(event, timeZone)}
          {event.recurring ? (
            <span className="ml-2 inline-flex items-center gap-1">
              <Repeat aria-hidden className="size-3.5" /> Repeats
            </span>
          ) : null}
        </span>
      </p>
      {event.location ? (
        <p className="text-meta flex items-start gap-2">
          <MapPin aria-hidden className="text-muted-foreground mt-0.5 size-4 shrink-0" />
          <span className="wrap-break-word">{event.location}</span>
        </p>
      ) : null}
      {event.meetUrl ? (
        <Button asChild size="sm" className="self-start">
          <a href={event.meetUrl} target="_blank" rel="noopener noreferrer">
            <VideoCamera aria-hidden />
            Join Google Meet
          </a>
        </Button>
      ) : null}
      {event.myResponse && !event.isOrganizer ? (
        <p className="text-meta">
          Your answer: <span className="font-semibold">{RESPONSE_WORDS[event.myResponse]}</span>
        </p>
      ) : null}

      {detail.isPending ? (
        <div className="flex flex-col gap-2" aria-hidden>
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ) : detail.isError ? (
        <p className="text-meta text-destructive flex items-center gap-2" role="alert">
          <WarningCircle aria-hidden className="size-4" /> We couldn&apos;t load the rest of this
          event.
        </p>
      ) : (
        <>
          {detail.data.attendees.length > 0 ? (
            <div className="flex flex-col gap-1">
              <p className="text-meta text-muted-foreground flex items-center gap-2">
                <Group aria-hidden className="size-4" />
                {detail.data.attendees.length === 1
                  ? "1 guest"
                  : `${detail.data.attendees.length} guests`}
              </p>
              <ul className="text-meta flex max-h-32 flex-col gap-0.5 overflow-y-auto pl-6">
                {detail.data.attendees.map((a) => (
                  <li key={a.email} className="flex justify-between gap-2">
                    <span className="truncate">
                      {a.name || a.email}
                      {a.organizer ? " (organiser)" : ""}
                    </span>
                    <span className="text-muted-foreground shrink-0">
                      {RESPONSE_WORDS[a.response]}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {detail.data.description ? (
            <p className="text-meta max-h-40 overflow-y-auto wrap-break-word whitespace-pre-wrap">
              {detail.data.description}
            </p>
          ) : null}
        </>
      )}
      {event.htmlLink ? (
        <a
          href={event.htmlLink}
          target="_blank"
          rel="noopener noreferrer"
          className="text-meta text-primary-strong inline-flex items-center gap-1 self-start underline-offset-4 hover:underline"
        >
          Open in Google Calendar <OpenNewWindow aria-hidden className="size-3.5" />
        </a>
      ) : null}
      {actions ? (
        <div className="flex flex-wrap gap-2 border-t pt-3">
          {event.isOrganizer ? (
            <Button
              size="sm"
              variant="outline"
              disabled={detail.isPending}
              onClick={() => {
                onDone?.();
                actions.edit(event, detail.data);
              }}
            >
              <EditPencil aria-hidden />
              Edit
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onDone?.();
              actions.remove(event);
            }}
          >
            <Trash aria-hidden />
            {event.isOrganizer ? "Delete" : "Remove from my calendar"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
