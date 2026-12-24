import {
  eventDetailSchema,
  eventInputSchema,
  preferencesSchema,
  rangeInputSchema,
  rangeOutputSchema,
  setViewInputSchema,
  syncOutputSchema,
} from "@repo/services/calendar/model";
import { zodUndefinedModel } from "../../schema";
import { calendarService } from "../../services";
import { protectedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Calendar"];
const getPath = generatePath("/calendar");

/**
 * Google Calendar (T4.1–T4.4 reading). Events come from OneDesk's copy of the person's
 * primary calendar; `sync` reloads a range from Google. Everything is scoped to the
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
});