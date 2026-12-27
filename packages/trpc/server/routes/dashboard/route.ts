import {
  dashboardSummarySchema,
  overviewInputSchema,
  overviewOutputSchema,
} from "@repo/services/dashboard/model";
import { zodUndefinedModel } from "../../schema";
import { dashboardService } from "../../services";
import { protectedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Dashboard"];
const getPath = generatePath("/dashboard");

export const dashboardRouter = router({
  /** Greeting, today's quote, missed / incoming / upcoming and stats for the home page. */
  summary: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/summary"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(dashboardSummarySchema)
    .query(({ ctx }) => dashboardService.summary(ctx.auth.userId)),

  /** ⌘J overview (T7.5c): missed / incoming mail and meetings, narrowed by words. */
  overview: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/overview"), tags: TAGS, protect: true } })
    .input(overviewInputSchema)
    .output(overviewOutputSchema)
    .query(({ ctx, input }) => dashboardService.overview(ctx.auth.userId, input.query)),
});
