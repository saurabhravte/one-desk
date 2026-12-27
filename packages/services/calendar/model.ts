import { z } from "zod";

/** Longest range one request may cover: a month view is 6 weeks (plus a DST hour). */
export const MAX_RANGE_DAYS = 43;
const DAY_MS = 86_400_000;

export const calendarViewSchema = z.enum(["week", "month"]);
export type CalendarView = z.infer<typeof calendarViewSchema>;

/** [from, to) as instants. The web app sends local-midnight boundaries in the person's zone. */
export const rangeInputSchema = z
  .object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) })
  .refine((r) => Date.parse(r.to) > Date.parse(r.from), {
    message: "The range must end after it starts.",
  })
  .refine((r) => Date.parse(r.to) - Date.parse(r.from) <= MAX_RANGE_DAYS * DAY_MS, {
    message: `Ask for at most ${MAX_RANGE_DAYS} days at a time.`,
  });
export type RangeInput = z.infer<typeof rangeInputSchema>;

export const calendarResponseSchema = z.enum(["needs_action", "accepted", "tentative", "declined"]);

/** One event in a range (enough to draw it and show the quick details). */
export const eventSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  startAt: z.iso.datetime(),
  endAt: z.iso.datetime(),
  /** Shown by date: startAt/endAt are 00:00 UTC, and the end date is exclusive. */
  allDay: z.boolean(),
  location: z.string(),
  meetUrl: z.url().nullable(),
  htmlLink: z.url().nullable(),
  status: z.enum(["confirmed", "tentative"]),
  /** Your answer as a guest; organisers count as accepted; null when unknown. */
  myResponse: calendarResponseSchema.nullable(),
  isOrganizer: z.boolean(),
  attendeeCount: z.number().int().nonnegative(),
  recurring: z.boolean(),
});
export type EventSummary = z.infer<typeof eventSummarySchema>;

export const attendeeSchema = z.object({
  email: z.string(),
  name: z.string(),
  response: calendarResponseSchema,
  organizer: z.boolean(),
  optional: z.boolean(),
  self: z.boolean(),
});

/** Everything about one event (the details panel). */
export const eventDetailSchema = eventSummarySchema.extend({
  description: z.string().nullable(),
  attendees: z.array(attendeeSchema),
  organizerEmail: z.string().nullable(),
  timezone: z.string().nullable(),
});
export type EventDetail = z.infer<typeof eventDetailSchema>;

export const calendarSyncStateSchema = z.object({
  connected: z.boolean(),
  /** True until the first import (30 days back, 180 ahead) has finished. */
  importing: z.boolean(),
  lastSyncedAt: z.iso.datetime().nullable(),
});
export type CalendarSyncState = z.infer<typeof calendarSyncStateSchema>;

export const rangeOutputSchema = z.object({
  events: z.array(eventSummarySchema),
  sync: calendarSyncStateSchema,
});
export type RangeOutput = z.infer<typeof rangeOutputSchema>;

export const syncOutputSchema = z.object({
  /** Events added, changed or removed in that range. */
  changed: z.number().int().nonnegative(),
  importStarted: z.boolean(),
  sync: calendarSyncStateSchema,
});
export type CalendarSyncOutput = z.infer<typeof syncOutputSchema>;

export const eventInputSchema = z.object({ id: z.uuid() });

export const preferencesSchema = z.object({
  view: calendarViewSchema,
  /** 0 = Sunday … 6 = Saturday. */
  weekStartsOn: z.number().int().min(0).max(6),
});
export type CalendarPreferences = z.infer<typeof preferencesSchema>;

export const setViewInputSchema = z.object({ view: calendarViewSchema });

// ── writing (T4.2, T4.5, T4.7) ─────────────────────────────────────────────

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
/** Longest event OneDesk creates or edits. */
export const MAX_EVENT_DAYS = 366;
export const MAX_GUESTS = 100;

function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function isDate(key: string): boolean {
  if (!DATE_KEY.test(key)) return false;
  const d = new Date(`${key}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === key;
}

/**
 * What the person fills in. Timed events use instants (startAt/endAt); all-day events
 * use dates (startDate/endDate, the end date included). `timeZone` is the person's.
 */
export const eventFieldsSchema = z
  .object({
    title: z.string().trim().max(1024).default(""),
    allDay: z.boolean().default(false),
    startAt: z.iso.datetime({ offset: true }).optional(),
    endAt: z.iso.datetime({ offset: true }).optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    timeZone: z.string().max(64).refine(isZone, { message: "Unknown time zone." }),
    location: z.string().trim().max(1024).default(""),
    description: z.string().max(8192).default(""),
    guests: z
      .array(z.email().max(254))
      .max(MAX_GUESTS, { message: `Invite at most ${MAX_GUESTS} people.` })
      .default([]),
    /** Add (or keep) a Google Meet video call. */
    meet: z.boolean().default(false),
  })
  .superRefine((f, ctx) => {
    if (f.allDay) {
      if (!f.startDate || !f.endDate || !isDate(f.startDate) || !isDate(f.endDate)) {
        ctx.addIssue({ code: "custom", message: "Choose the days.", path: ["startDate"] });
        return;
      }
      const days = (Date.parse(f.endDate) - Date.parse(f.startDate)) / 86_400_000;
      if (days < 0) {
        ctx.addIssue({
          code: "custom",
          message: "The event must end after it starts.",
          path: ["endDate"],
        });
      } else if (days >= MAX_EVENT_DAYS) {
        ctx.addIssue({ code: "custom", message: "That's longer than a year.", path: ["endDate"] });
      }
      return;
    }
    if (!f.startAt || !f.endAt) {
      ctx.addIssue({ code: "custom", message: "Choose a start and end time.", path: ["startAt"] });
      return;
    }
    const ms = Date.parse(f.endAt) - Date.parse(f.startAt);
    if (ms <= 0) {
      ctx.addIssue({
        code: "custom",
        message: "The event must end after it starts.",
        path: ["endAt"],
      });
    } else if (ms > MAX_EVENT_DAYS * 86_400_000) {
      ctx.addIssue({ code: "custom", message: "That's longer than a year.", path: ["endAt"] });
    }
  });
export type EventFields = z.output<typeof eventFieldsSchema>;
export type EventFieldsInput = z.input<typeof eventFieldsSchema>;

export const createEventInputSchema = eventFieldsSchema;
export const updateEventInputSchema = z.object({ id: z.uuid(), fields: eventFieldsSchema });
/** `timeZone`: the person's, used for Undo when the event has none of its own. */
export const deleteEventInputSchema = z.object({
  id: z.uuid(),
  timeZone: z.string().max(64).refine(isZone).optional(),
});

/** The fields as they were, so Undo can put them back. */
const eventFieldsOutputSchema = z.object({
  title: z.string(),
  allDay: z.boolean(),
  startAt: z.string().optional(),
  endAt: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  timeZone: z.string(),
  location: z.string(),
  description: z.string(),
  guests: z.array(z.string()),
  meet: z.boolean(),
});

export const createEventOutputSchema = z.object({
  event: eventSummarySchema,
  /** People Google emailed an invitation. */
  invited: z.number().int().nonnegative(),
});
export const updateEventOutputSchema = z.object({
  event: eventSummarySchema,
  before: eventFieldsOutputSchema,
  /** People Google emailed about the change. */
  notified: z.number().int().nonnegative(),
});
export const deleteEventOutputSchema = z.object({
  deleted: eventFieldsOutputSchema,
  notified: z.number().int().nonnegative(),
});
