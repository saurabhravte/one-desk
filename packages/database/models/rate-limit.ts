import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Fixed-window rate-limit counters (SECURITY §7), used by the Postgres store in
 * production so limits hold across API instances. Infrastructure, not user data:
 * UNLOGGED (migration 0004), only app_system touches it, no RLS.
 * `key` = "<limiter>:<user id or IP key>".
 */
export const rateLimitHitsTable = pgTable(
  "rate_limit_hits",
  {
    key: text("key").primaryKey(),
    hits: integer("hits").notNull(),
    resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("rate_limit_hits_reset_at_idx").on(t.resetAt)],
);
