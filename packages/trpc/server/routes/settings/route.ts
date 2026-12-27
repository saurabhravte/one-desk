import { settingsSchema, settingsUpdateSchema } from "@repo/services/settings/model";
import { zodUndefinedModel } from "../../schema";
import { settingsService } from "../../services";
import { protectedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Settings"];
const getPath = generatePath("/settings");

/** The person's preferences (T7.5). Each change is in History and can be undone there. */
export const settingsRouter = router({
  get: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(settingsSchema)
    .query(({ ctx }) => settingsService.get(ctx.auth.userId)),
  update: protectedProcedure
    .meta({ openapi: { method: "PATCH", path: getPath("/"), tags: TAGS, protect: true } })
    .input(settingsUpdateSchema)
    .output(settingsSchema)
    .mutation(({ ctx, input }) => settingsService.update(ctx.auth.userId, input)),
});
