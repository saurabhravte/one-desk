import { deleteAccountInputSchema, okSchema } from "@repo/services/user/model";
import { zodUndefinedModel } from "../../schema";
import { userService } from "../../services";
import { protectedProcedure, rateLimitedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["User"];
const getPath = generatePath("/user");

export const userRouter = router({
  /** "I'm here": updates last_seen_at at most once a minute (dashboard "missed"). */
  touch: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/touch"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(okSchema)
    .mutation(async ({ ctx }) => {
      await userService.touch(ctx.auth.userId);
      return { ok: true as const };
    }),

  /** Deletes the account and all its data, here and at Clerk. */
  deleteAccount: rateLimitedProcedure("sensitive")
    .meta({ openapi: { method: "POST", path: getPath("/delete"), tags: TAGS, protect: true } })
    .input(deleteAccountInputSchema)
    .output(okSchema)
    .mutation(async ({ ctx }) => {
      await userService.deleteAccount(ctx.auth.userId, ctx.auth.clerkId);
      return { ok: true as const };
    }),
});
