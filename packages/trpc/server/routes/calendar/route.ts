import {
  createEventInputSchema,
  createEventOutputSchema,
  deleteEventInputSchema,
  deleteEventOutputSchema,
  eventDetailSchema,
  eventInputSchema,
  preferencesSchema,
  rangeInputSchema,
  rangeOutputSchema,
  setViewInputSchema,
  syncOutputSchema,
  updateEventInputSchema,
  updateEventOutputSchema,
} from "@repo/services/calendar/model";
import { zodUndefinedModel } from "../../schema";
import { calendarService } from "../../services";
import { protectedProcedure, rateLimitedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Calendar"];
const getPath = generatePath("/calendar");

/**
 * Google Calendar (T4.1–T4.5). Events come from OneDesk's copy of the person's primary
 * calendar; `sync` reloads a range from Google. Creating, changing and deleting can email
 * guests, so they share the per-person "send" limit. Everything is scoped to the
 * signed-in person by the service (and RLS).
 */
export const calendarRouter = router({
  range: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/events"), tags: TAGS, protect: true } })
    .input(rangeInputSchema)
    .output(rangeOutputSchema)
    .query(({ ctx, input }) => calendarService.range(ctx.auth.userId, input)),

  event: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/events/{id}"), tags: TAGS, protect: true } })
    .input(eventInputSchema)
    .output(eventDetailSchema)
    .query(({ ctx, input }) => calendarService.event(ctx.auth.userId, input.id)),

  /** Reads a range again from Google (throttled server-side to once a minute per range). */
  sync: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/sync"), tags: TAGS, protect: true } })
    .input(rangeInputSchema)
    .output(syncOutputSchema)
    .mutation(({ ctx, input }) => calendarService.sync(ctx.auth.userId, input)),

  preferences: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/preferences"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(preferencesSchema)
    .query(({ ctx }) => calendarService.preferences(ctx.auth.userId)),

  setView: protectedProcedure
    .meta({
      openapi: { method: "POST", path: getPath("/preferences/view"), tags: TAGS, protect: true },
    })
    .input(setViewInputSchema)
    .output(setViewInputSchema)
    .mutation(({ ctx, input }) => calendarService.setView(ctx.auth.userId, input.view)),

  /** Creates an event; guests get Google's invitation, Meet is added when asked. */
  createEvent: rateLimitedProcedure("send")
    .meta({ openapi: { method: "POST", path: getPath("/events"), tags: TAGS, protect: true } })
    .input(createEventInputSchema)
    .output(createEventOutputSchema)
    .mutation(({ ctx, input }) => calendarService.createEvent(ctx.auth.userId, input)),

  /** Changes an event you organise; returns how it was, for Undo. */
  updateEvent: rateLimitedProcedure("send")
    .meta({
      openapi: { method: "POST", path: getPath("/events/{id}/update"), tags: TAGS, protect: true },
    })
    .input(updateEventInputSchema)
    .output(updateEventOutputSchema)
    .mutation(({ ctx, input }) =>
      calendarService.updateEvent(ctx.auth.userId, input.id, input.fields),
    ),

  /** Deletes an event (guests told if you organise it); returns it, for Undo. */
  deleteEvent: rateLimitedProcedure("send")
    .meta({
      openapi: { method: "POST", path: getPath("/events/{id}/delete"), tags: TAGS, protect: true },
    })
    .input(deleteEventInputSchema)
    .output(deleteEventOutputSchema)
    .mutation(({ ctx, input }) =>
      calendarService.deleteEvent(ctx.auth.userId, input.id, input.timeZone),
    ),
});
