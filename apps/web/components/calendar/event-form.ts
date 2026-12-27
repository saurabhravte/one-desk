/**
 * The event form's state and its conversions (T4.5): a draft in the person's own
 * terms (days and "HH:MM" times in their zone) ↔ the fields the API takes. Pure, so
 * the rules are easy to test.
 */
import type { RouterInputs } from "@repo/trpc/client";
import type { CalendarEvent, CalendarEventDetail } from "~/hooks/api/calendar";
import type { Recipient } from "~/hooks/api/compose";
import { addDays, dateKey, timeKey, zonedInstant } from "~/lib/calendar-dates";

export type EventFieldsInput = RouterInputs["calendar"]["createEvent"];

export type EventDraft = {
  title: string;
  allDay: boolean;
  startDay: string;
  startTime: string;
  /** For all-day events: the last day, included. */
  endDay: string;
  endTime: string;
  location: string;
  description: string;
  guests: Recipient[];
  meet: boolean;
  /** Once the person flips the Meet switch, adding guests no longer turns it on. */
  meetTouched: boolean;
};

/** A new event's length. */
export const DEFAULT_MINUTES = 30;

function hhmm(minutes: number): string {
  const m = Math.max(0, Math.min(24 * 60 - 1, Math.round(minutes)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** A new event starting at `minutes` past midnight on `day`. */
export function draftAt(day: string, minutes: number): EventDraft {
  const start = Math.min(minutes, 24 * 60 - DEFAULT_MINUTES);
  return {
    title: "",
    allDay: false,
    startDay: day,
    startTime: hhmm(start),
    endDay: day,
    endTime: hhmm(start + DEFAULT_MINUTES),
    location: "",
    description: "",
    guests: [],
    meet: false,
    meetTouched: false,
  };
}

/** A new event for the "New event" button: the next half hour today, else 09:00. */
export function draftForDay(day: string, now: Date, timeZone: string): EventDraft {
  if (day !== dateKey(now, timeZone)) return draftAt(day, 9 * 60);
  const [h, m] = timeKey(now, timeZone).split(":").map(Number) as [number, number];
  return draftAt(day, Math.ceil((h * 60 + m + 1) / 30) * 30);
}

/** An existing event, ready to edit. */
export function draftFromEvent(
  event: CalendarEvent,
  detail: CalendarEventDetail | undefined,
  timeZone: string,
): EventDraft {
  const guests = (detail?.attendees ?? [])
    .filter((a) => !a.self && !a.organizer)
    .map((a) => ({ email: a.email, name: a.name }));
  const base = {
    title: event.title,
    location: event.location,
    description: detail?.description ?? "",
    guests,
    meet: event.meetUrl !== null,
    meetTouched: true,
  };
  if (event.allDay) {
    const startDay = event.startAt.slice(0, 10);
    const last = addDays(event.endAt.slice(0, 10), -1);
    return {
      ...base,
      allDay: true,
      startDay,
      endDay: last < startDay ? startDay : last,
      startTime: "09:00",
      endTime: "09:30",
    };
  }
  const start = new Date(event.startAt);
  const end = new Date(event.endAt);
  return {
    ...base,
    allDay: false,
    startDay: dateKey(start, timeZone),
    startTime: timeKey(start, timeZone),
    endDay: dateKey(end, timeZone),
    endTime: timeKey(end, timeZone),
  };
}

/** The draft as the API takes it, or the first thing to fix, in plain words. */
export function fieldsFromDraft(
  draft: EventDraft,
  timeZone: string,
): { fields: EventFieldsInput } | { error: string } {
  const common = {
    title: draft.title.trim(),
    timeZone,
    location: draft.location.trim(),
    description: draft.description,
    guests: draft.guests.map((g) => g.email),
    meet: draft.meet,
  };
  if (!draft.startDay || !draft.endDay) return { error: "Choose the days." };
  if (draft.allDay) {
    if (draft.endDay < draft.startDay) return { error: "The event must end after it starts." };
    return {
      fields: { ...common, allDay: true, startDate: draft.startDay, endDate: draft.endDay },
    };
  }
  if (!draft.startTime || !draft.endTime) return { error: "Choose a start and end time." };
  const start = zonedInstant(draft.startDay, draft.startTime, timeZone);
  const end = zonedInstant(draft.endDay, draft.endTime, timeZone);
  if (end <= start) return { error: "The event must end after it starts." };
  return {
    fields: {
      ...common,
      allDay: false,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    },
  };
}

/**
 * Moves the end with the start, keeping the length (as calendars do when you change
 * the start time); other edits apply as they are.
 */
export function withStart(
  draft: EventDraft,
  startDay: string,
  startTime: string,
  timeZone: string,
) {
  if (draft.allDay) {
    const days = Math.max(0, (Date.parse(draft.endDay) - Date.parse(draft.startDay)) / 86_400_000);
    return { ...draft, startDay, endDay: addDays(startDay, days) };
  }
  const oldStart = zonedInstant(draft.startDay, draft.startTime, timeZone).getTime();
  const oldEnd = zonedInstant(draft.endDay, draft.endTime, timeZone).getTime();
  const length = Math.max(oldEnd - oldStart, 15 * 60_000);
  const start = zonedInstant(startDay, startTime, timeZone);
  const end = new Date(start.getTime() + length);
  return {
    ...draft,
    startDay,
    startTime,
    endDay: dateKey(end, timeZone),
    endTime: timeKey(end, timeZone),
  };
}

/** Adding the first guest turns Meet on, unless the person already chose. */
export function withGuests(draft: EventDraft, guests: Recipient[]): EventDraft {
  const meet =
    !draft.meetTouched && draft.guests.length === 0 && guests.length > 0 ? true : draft.meet;
  return { ...draft, guests, meet };
}

/** What a saved event looks like before Google answers (optimistic). */
export function previewEvent(id: string, fields: EventFieldsInput): CalendarEvent {
  const allDay = fields.allDay === true;
  return {
    id,
    title: fields.title ?? "",
    startAt: allDay ? `${fields.startDate}T00:00:00.000Z` : fields.startAt!,
    endAt: allDay ? `${addDays(fields.endDate!, 1)}T00:00:00.000Z` : fields.endAt!,
    allDay,
    location: fields.location ?? "",
    meetUrl: null,
    htmlLink: null,
    status: "confirmed",
    myResponse: "accepted",
    isOrganizer: true,
    attendeeCount: fields.guests?.length ?? 0,
    recurring: false,
  };
}
