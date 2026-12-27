import { initTRPC, TRPCError } from "@trpc/server";
import type { OpenApiMeta } from "trpc-to-openapi";
import { ZodError } from "zod";
import { logger } from "@repo/logger";
import { isAppError } from "@repo/services/utils/errors";
import {
  createUserRateLimiter,
  parseRateLimitConfig,
  type RateLimitGroup,
  type UserRateLimiter,
} from "@repo/services/utils/rate-limit";
import type { Context } from "./context";

const GENERIC_MESSAGE = "Something went wrong on our side. Try again.";
const INPUT_MESSAGE = "Something in that request isn't right. Check it and try again.";

export const tRPCContext = initTRPC
  .meta<OpenApiMeta>()
  .context<Context>()
  .create({
    // Live updates (T8.3): a ping keeps proxies from closing a quiet stream; the browser
    // reconnects (with a fresh token) when it hears nothing for a while.
    sse: {
      ping: { enabled: true, intervalMs: 15_000 },
      client: { reconnectAfterInactivityMs: 40_000 },
    },
    // Plain-language messages only; never stack traces or upstream text (RULES §4).
    errorFormatter({ shape, error }) {
      const { stack: _stack, ...data } = shape.data;
      if (error.cause instanceof ZodError) {
        // Our own refinements carry plain-language messages ("The event must end after
        // it starts."); anything else gets the generic one.
        const custom = error.cause.issues.find((i) => i.code === "custom" && i.message);
        return { ...shape, message: custom?.message ?? INPUT_MESSAGE, data };
      }
      if (shape.data.code === "INTERNAL_SERVER_ERROR") {
        return { ...shape, message: GENERIC_MESSAGE, data };
      }
      return { ...shape, data };
    },
  });

export const router = tRPCContext.router;

/** Maps service errors (AppError) to TRPC codes with their plain-language message. */
const errorMapping = tRPCContext.middleware(async ({ next, ctx, path }) => {
  const result = await next();
  if (!result.ok) {
    const cause = result.error.cause;
    if (isAppError(cause)) {
      throw new TRPCError({ code: cause.code, message: cause.userMessage, cause });
    }
    if (result.error.code === "INTERNAL_SERVER_ERROR") {
      logger.error("Procedure failed", {
        path,
        requestId: ctx.requestId,
        err: cause ?? result.error,
      });
    }
  }
  return result;
});

export const publicProcedure = tRPCContext.procedure.use(errorMapping);

const limits = parseRateLimitConfig(process.env);
const limiters = new Map<RateLimitGroup, UserRateLimiter>();
function limiter(group: RateLimitGroup): UserRateLimiter {
  let l = limiters.get(group);
  if (!l) {
    l = createUserRateLimiter(group, limits);
    limiters.set(group, l);
  }
  return l;
}

/** Signed-in only. Adds `ctx.auth`; counts against the per-user default limit. */
export const protectedProcedure = publicProcedure.use(async ({ ctx, next }) => {
  const auth = await ctx.getAuth();
  await limiter("default").consume(auth.userId);
  return next({ ctx: { ...ctx, auth } });
});

/** Signed-in + an extra per-user limit for a route group (SECURITY §7). */
export function rateLimitedProcedure(...groups: RateLimitGroup[]) {
  return protectedProcedure.use(async ({ ctx, next }) => {
    for (const group of groups) await limiter(group).consume(ctx.auth.userId);
    return next();
  });
}

/** Admins only. Everyone else gets a bare FORBIDDEN with no detail. */
export const adminProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  if (ctx.auth.role !== "admin") {
    throw new TRPCError({ code: "FORBIDDEN", message: "You can't do that." });
  }
  return next();
});
