import {
  historyListInputSchema,
  historyListOutputSchema,
  historyStatsInputSchema,
  historyStatsOutputSchema,
  historyUndoInputSchema,
  historyUndoOutputSchema,
} from "@repo/services/history/model";
import { historyService, historyUndoService } from "../../services";
import { protectedProcedure, rateLimitedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["History"];
const getPath = generatePath("/history");

/** The History page (T7.1): what you and the assistant did, a chart, and Undo. */
export const historyRouter = router({
  list: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/"), tags: TAGS, protect: true } })
    .input(historyListInputSchema)
    .output(historyListOutputSchema)
    .query(({ ctx, input }) => historyService.list(ctx.auth.userId, input)),
  stats: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/stats"), tags: TAGS, protect: true } })
    .input(historyStatsInputSchema)
    .output(historyStatsOutputSchema)
    .query(({ ctx, input }) => historyService.stats(ctx.auth.userId, input.days)),
  /** Reaches Gmail or Google Calendar, so it counts like a send. */
  undo: rateLimitedProcedure("send")
    .meta({ openapi: { method: "POST", path: getPath("/undo"), tags: TAGS, protect: true } })
    .input(historyUndoInputSchema)
    .output(historyUndoOutputSchema)
    .mutation(({ ctx, input }) => historyUndoService.undo(ctx.auth.userId, input.id)),
});
