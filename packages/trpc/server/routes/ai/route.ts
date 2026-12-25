import {
  aiKeyInfoSchema,
  checkKeyInputSchema,
  checkKeyOutputSchema,
  providerInputSchema,
  providersOutputSchema,
  removeKeyOutputSchema,
  saveKeyInputSchema,
  setModelInputSchema,
} from "@repo/services/ai/model";
import { zodUndefinedModel } from "../../schema";
import { aiService } from "../../services";
import { protectedProcedure, rateLimitedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["AI"];
const getPath = generatePath("/ai");

/**
 * The person's own AI keys (T5.3) and whether AI works for them (T5.3b). Keys go in and
 * never come back out: answers carry the last four characters only. Checking and saving
 * a key reach the provider, so both share the per-person "sensitive" limit.
 */
export const aiRouter = router({
  providers: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/providers"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(providersOutputSchema)
    .query(({ ctx }) => aiService.providers(ctx.auth.userId)),

  /** Tries a key with the provider; nothing is stored. */
  checkKey: rateLimitedProcedure("sensitive")
    .meta({ openapi: { method: "POST", path: getPath("/keys/check"), tags: TAGS, protect: true } })
    .input(checkKeyInputSchema)
    .output(checkKeyOutputSchema)
    .mutation(({ ctx, input }) => aiService.checkKey(ctx.auth.userId, input.provider, input.key)),

  /** Checks the key again, then stores it encrypted (replacing any earlier one). */
  saveKey: rateLimitedProcedure("sensitive")
    .meta({ openapi: { method: "POST", path: getPath("/keys"), tags: TAGS, protect: true } })
    .input(saveKeyInputSchema)
    .output(aiKeyInfoSchema)
    .mutation(({ ctx, input }) => aiService.saveKey(ctx.auth.userId, input)),

  removeKey: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/keys/remove"), tags: TAGS, protect: true } })
    .input(providerInputSchema)
    .output(removeKeyOutputSchema)
    .mutation(({ ctx, input }) => aiService.removeKey(ctx.auth.userId, input.provider)),

  setModel: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/keys/model"), tags: TAGS, protect: true } })
    .input(setModelInputSchema)
    .output(aiKeyInfoSchema)
    .mutation(({ ctx, input }) => aiService.setModel(ctx.auth.userId, input.provider, input.model)),
});