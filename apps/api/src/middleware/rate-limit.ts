import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import type { RequestHandler } from "express";
import {
  createRateLimitStore,
  type IpRateLimitGroup,
  type RateLimitConfig,
} from "@repo/services/utils/rate-limit";

/**
 * Per-IP limits at the HTTP layer. Per-user limits for signed-in requests run in the
 * tRPC middleware (packages/trpc), keyed by the verified user id.
 */
export function ipRateLimit(group: IpRateLimitGroup, config: RateLimitConfig): RequestHandler {
  const rule = config.ip[group];
  return rateLimit({
    windowMs: rule.windowMs,
    limit: rule.limit,
    store: createRateLimitStore(`ip-${group}`, config),
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? "unknown"),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: "TOO_MANY_REQUESTS",
          message: "Too many requests. Wait a minute and try again.",
        },
      });
    },
  });
}
