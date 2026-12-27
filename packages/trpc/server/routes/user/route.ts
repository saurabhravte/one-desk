import {
  deleteAccountInputSchema,
  okSchema,
  syncTimeZoneInputSchema,
  syncTimeZoneOutputSchema,
} from "@repo/services/user/model";
import { zodUndefinedModel } from "../../schema";
import { billingService, userService } from "../../services";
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

  /** The browser's time zone, sent once per session; stored only when it changed. */
  /** Hides the dashboard's setup checklist (kept on the account, so on every device). */
  dismissChecklist: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: getPath("/onboarding/dismiss-checklist"),
        tags: TAGS,
        protect: true,
      },
    })
    .input(zodUndefinedModel)
    .output(okSchema)
    .mutation(async ({ ctx }) => {
      await userService.dismissChecklist(ctx.auth.userId);
      return { ok: true as const };
    }),

  syncTimeZone: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/time-zone"), tags: TAGS, protect: true } })
    .input(syncTimeZoneInputSchema)
    .output(syncTimeZoneOutputSchema)
    .mutation(({ ctx, input }) => userService.syncTimeZone(ctx.auth.userId, input.timeZone)),

  /** Deletes the account and all its data, here and at Clerk. */
  deleteAccount: rateLimitedProcedure("sensitive")
    .meta({ openapi: { method: "POST", path: getPath("/delete"), tags: TAGS, protect: true } })
    .input(deleteAccountInputSchema)
    .output(okSchema)
    .mutation(async ({ ctx }) => {
      // Stop Pro payments first; if that fails, nothing is deleted.
      await billingService.stopForDeletion(ctx.auth.userId);
      await userService.deleteAccount(ctx.auth.userId, ctx.auth.clerkId);
      return { ok: true as const };
    }),
});
