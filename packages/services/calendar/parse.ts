/**
 * Google Calendar event → our `calendar_events` row (T4.1). Pure, so it's easy to test.
 *
 * - Cancelled events and working-location markers return null (not shown).
 * - All-day events keep their dates: 00:00 UTC on the first day to 00:00 UTC on the day
 *   after the last (Google's end date is exclusive).
 * - Descriptions may be HTML; we keep plain text only, like mail bodies.
 * - Links are kept only when they are https (meetUrl, htmlLink).
 */
import type { CalendarAttendee } from "@repo/database/schema";
import type { CalendarApiEvent } from "../clients/corsair";
import { htmlToText } from "../gmail/parse";

export const MAX_TITLE = 1024;
export const MAX_LOCATION = 1024;
export const MAX_DESCRIPTION = 8192;
export const MAX_ATTENDEES = 100;

export type ParsedEvent = {
  externalId: string;
  title: string;
  description: string | null;
  location: string;
  startAt: Date;
  endAt: Date;
  allDay: boolean;
  timezone: string | null;
  attendees: CalendarAttendee[];
  organizerEmail: string | null;
  isOrganizer: boolean;
  myResponse: CalendarAttendee["response"] | null;
  meetUrl: string | null;
  htmlLink: string | null;
  status: "confirmed" | "tentative";
  recurringEventId: string | null;
  etag: string | null;
};

const RESPONSES: Record<string, CalendarAttendee["response"]> = {
  needsAction: "needs_action",
  accepted: "accepted",
  tentative: "tentative",
  declined: "declined",
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseEvent(event: CalendarApiEvent): ParsedEvent | null {
  if (!event.id || event.status === "cancelled" || event.eventType === "workingLocation") {
    return null;
  }
  const times = eventTimes(event);
  if (!times) return null;

  const attendees: CalendarAttendee[] = (event.attendees ?? [])
    .filter((a) => a.email && !a.resource)
    .slice(0, MAX_ATTENDEES)
    .map((a) => ({
      email: a.email!.slice(0, 254),
      name: (a.displayName ?? "").slice(0, 200),
      response: RESPONSES[a.responseStatus ?? "needsAction"] ?? "needs_action",
      organizer: a.organizer === true,
      optional: a.optional === true,
      self: a.self === true,
    }));
  const me = attendees.find((a) => a.self);
  const isOrganizer = event.organizer ? event.organizer.self === true : true;

  return {
    externalId: event.id,
    title: (event.summary ?? "").trim().slice(0, MAX_TITLE),
    description: event.description
      ? plainText(event.description).slice(0, MAX_DESCRIPTION) || null
      : null,
    location: (event.location ?? "").trim().slice(0, MAX_LOCATION),
    ...times,
    timezone: event.start?.timeZone ?? null,
    attendees,
    organizerEmail: event.organizer?.email ?? null,
    isOrganizer,
    // Your answer when you're a guest; the organiser has accepted their own event.
    myResponse: me?.response ?? (isOrganizer ? "accepted" : null),
    meetUrl: https(event.hangoutLink ?? videoEntryPoint(event)),
    htmlLink: https(event.htmlLink),
    status: event.status === "tentative" ? "tentative" : "confirmed",
    recurringEventId: event.recurringEventId ?? null,
    etag: event.etag ?? null,
  };
}

function eventTimes(
  event: CalendarApiEvent,
): { startAt: Date; endAt: Date; allDay: boolean } | null {
  const { start, end } = event;
  if (start?.date && DATE.test(start.date)) {
    const startAt = new Date(`${start.date}T00:00:00Z`);
    const endDate = end?.date && DATE.test(end.date) ? end.date : null;
    const endAt = endDate
      ? new Date(`${endDate}T00:00:00Z`)
      : new Date(startAt.getTime() + 86_400_000);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) return null;
    return { startAt, endAt: endAt < startAt ? startAt : endAt, allDay: true };
  }
  if (!start?.dateTime) return null;
  const startAt = new Date(start.dateTime);
  const endAt = end?.dateTime ? new Date(end.dateTime) : startAt;
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) return null;
  return { startAt, endAt: endAt < startAt ? startAt : endAt, allDay: false };
}

function videoEntryPoint(event: CalendarApiEvent): string | undefined {
  return event.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri;
}

/** The URL if it is a well-formed https URL, else null (never javascript:, http:, …). */
export function https(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && value.length <= 2048 ? url.toString() : null;
  } catch {
    return null;
  }
}

function plainText(description: string): string {
  const looksHtml = /<[a-z][\s\S]*>/i.test(description);
  return (looksHtml ? htmlToText(description) : description).trim();
}
