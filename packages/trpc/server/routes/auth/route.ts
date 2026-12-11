import {
  authMeSchema,
  authSessionSchema,
  revokeSessionInputSchema,
} from "@repo/services/auth/model";
import { okSchema } from "@repo/services/user/model";
import { z, zodUndefinedModel } from "../../schema";
import { authService, userService } from "../../services";
import { protectedProcedure, rateLimitedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Authentication"];
const getPath = generatePath("/auth");

export const authRouter = router({
  /** The signed-in person and their current session. */
  me: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/me"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(authMeSchema)
    .query(async ({ ctx }) => ({
      user: await userService.getProfile(ctx.auth.userId),
      sessionId: ctx.auth.sessionId,
    })),

  /** Devices where this person is signed in (current first). */
  sessions: rateLimitedProcedure("sensitive")
    .meta({ openapi: { method: "GET", path: getPath("/sessions"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(z.array(authSessionSchema))
    .query(({ ctx }) => authService.listSessions(ctx.auth.clerkId, ctx.auth.sessionId)),

  /** Signs out another device. */
  revokeSession: rateLimitedProcedure("sensitive")
    .meta({
      openapi: { method: "POST", path: getPath("/sessions/revoke"), tags: TAGS, protect: true },
    })
    .input(revokeSessionInputSchema)
    .output(okSchema)
    .mutation(async ({ ctx, input }) => {
      await authService.revokeSession(ctx.auth, input.sessionId);
      return { ok: true as const };
    }),
});
