/**
 * Rate limiting (SECURITY §7). One store abstraction for both layers:
 *  - Express (apps/api): per-IP limits for webhooks and unauthenticated traffic,
 *    via express-rate-limit with these stores;
 *  - tRPC (packages/trpc): per-user limits per route group, via `consume()`.
 * Development/test use express-rate-limit's MemoryStore; production uses Postgres
 * (`rate_limit_hits`) so limits hold across API instances.
 */
import {
  MemoryStore,
  type ClientRateLimitInfo,
  type Options,
  type Store,
} from "express-rate-limit";
import { z } from "zod";
import { sql, systemDb } from "@repo/database";
import { RateLimitedError } from "./errors";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const limitsSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  RATE_LIMIT_AI_PER_MIN: z.coerce.number().int().positive().default(20),
  RATE_LIMIT_AI_PER_DAY: z.coerce.number().int().positive().default(300),
  RATE_LIMIT_AI_CLASSIFY_PER_MIN: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_SEARCH_PER_MIN: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_SEND_PER_MIN: z.coerce.number().int().positive().default(30),
  RATE_LIMIT_SENSITIVE_PER_MIN: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_WEBHOOK_PER_MIN: z.coerce.number().int().positive().default(600),
  RATE_LIMIT_DEFAULT_PER_MIN: z.coerce.number().int().positive().default(300),
  // Per-IP safety net in front of /trpc and /api (several people can share one IP).
  RATE_LIMIT_IP_PER_MIN: z.coerce.number().int().positive().default(1000),
});

/** Route groups for per-user limits on tRPC procedures. */
export type RateLimitGroup =
  "default" | "ai" | "aiDaily" | "aiClassify" | "search" | "send" | "sensitive";

/** Per-IP limiters at the Express layer. */
export type IpRateLimitGroup = "webhook" | "ip";

export type RateLimitRule = { limit: number; windowMs: number };

export type RateLimitConfig = {
  production: boolean;
  user: Record<RateLimitGroup, RateLimitRule>;
  ip: Record<IpRateLimitGroup, RateLimitRule>;
};

export function parseRateLimitConfig(source: Record<string, string | undefined>): RateLimitConfig {
  const result = limitsSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid RATE_LIMIT_* variables:\n${z.prettifyError(result.error)}`);
  }
  const e = result.data;
  const perMinute = (limit: number): RateLimitRule => ({ limit, windowMs: MINUTE });
  return {
    production: e.NODE_ENV === "production",
    user: {
      default: perMinute(e.RATE_LIMIT_DEFAULT_PER_MIN),
      ai: perMinute(e.RATE_LIMIT_AI_PER_MIN),
      aiDaily: { limit: e.RATE_LIMIT_AI_PER_DAY, windowMs: DAY },
      aiClassify: perMinute(e.RATE_LIMIT_AI_CLASSIFY_PER_MIN),
      search: perMinute(e.RATE_LIMIT_SEARCH_PER_MIN),
      send: perMinute(e.RATE_LIMIT_SEND_PER_MIN),
      sensitive: perMinute(e.RATE_LIMIT_SENSITIVE_PER_MIN),
    },
    ip: {
      webhook: perMinute(e.RATE_LIMIT_WEBHOOK_PER_MIN),
      ip: perMinute(e.RATE_LIMIT_IP_PER_MIN),
    },
  };
}

/** Fixed-window counters in Postgres (production). Keys are prefixed per limiter. */
export class PostgresRateLimitStore implements Store {
  windowMs = MINUTE;
  readonly prefix: string;

  constructor(prefix: string) {
    this.prefix = `${prefix}:`;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const result = await systemDb.execute<{ hits: number; reset_at: Date }>(sql`
      INSERT INTO rate_limit_hits (key, hits, reset_at)
      VALUES (${this.prefix + key}, 1, now() + ${this.windowMs} * interval '1 millisecond')
      ON CONFLICT (key) DO UPDATE SET
        hits = CASE WHEN rate_limit_hits.reset_at <= now() THEN 1 ELSE rate_limit_hits.hits + 1 END,
        reset_at = CASE WHEN rate_limit_hits.reset_at <= now()
                        THEN now() + ${this.windowMs} * interval '1 millisecond'
                        ELSE rate_limit_hits.reset_at END
      RETURNING hits, reset_at`);
    // Occasionally clear long-expired counters so the table stays small.
    if (Math.random() < 0.01) {
      void systemDb.execute(
        sql`DELETE FROM rate_limit_hits WHERE reset_at < now() - interval '1 day'`,
      );
    }
    const row = result.rows[0];
    return {
      totalHits: Number(row?.hits ?? 1),
      resetTime: row ? new Date(row.reset_at) : undefined,
    };
  }

  async decrement(key: string): Promise<void> {
    await systemDb.execute(
      sql`UPDATE rate_limit_hits SET hits = greatest(hits - 1, 0) WHERE key = ${this.prefix + key}`,
    );
  }

  async resetKey(key: string): Promise<void> {
    await systemDb.execute(sql`DELETE FROM rate_limit_hits WHERE key = ${this.prefix + key}`);
  }
}

/** MemoryStore locally and in tests; Postgres in production. */
export function createRateLimitStore(name: string, config: RateLimitConfig): Store {
  return config.production ? new PostgresRateLimitStore(name) : new MemoryStore();
}

export type UserRateLimiter = {
  /** Counts one hit for `userId`; throws RateLimitedError when over the limit. */
  consume(userId: string): Promise<void>;
};

const FRIENDLY: Partial<Record<RateLimitGroup, string>> = {
  ai: "You're sending messages too quickly. Wait a minute and try again.",
  aiDaily: "You've reached today's AI limit.",
  send: "You're sending too quickly. Wait a minute and try again.",
};

/** Per-user limiter for one route group (used by the tRPC middleware). */
export function createUserRateLimiter(
  group: RateLimitGroup,
  config: RateLimitConfig,
): UserRateLimiter {
  const rule = config.user[group];
  const store = createRateLimitStore(`user-${group}`, config);
  void store.init?.({ windowMs: rule.windowMs } as Options);
  return {
    async consume(userId) {
      const { totalHits } = await store.increment(userId);
      if (totalHits > rule.limit) {
        throw new RateLimitedError(
          `rate limit ${group} exceeded`,
          FRIENDLY[group] ?? "Too many tries. Wait a minute and try again.",
        );
      }
    },
  };
}
