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