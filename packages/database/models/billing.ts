import { sql } from "drizzle-orm";
import { check, index, integer, pgEnum, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { idColumn, timestamps } from "../columns";
import { planEnum, usersTable } from "./user";

/** What the app's own AI is counted in, per person per local day. */
export const aiMetricEnum = pgEnum("ai_metric", ["chat", "classify", "embed"]);
export type AiMetric = (typeof aiMetricEnum.enumValues)[number];

/**
 * Plans' prices and daily AI caps (D30, Q14): data, not code. Seeded by migration;
 * the Razorpay parts of billing come in Phase 7.
 */
export const planLimitsTable = pgTable(
  "plan_limits",
  {
    plan: planEnum("plan").primaryKey(),
    /** In the smallest unit (paise). */
    priceAmount: integer("price_amount").notNull(),
    currency: text("currency").notNull().default("INR"),
    razorpayPlanId: text("razorpay_plan_id"),
    /** Daily caps on the app's own AI key (own keys have none). */
    aiChatPerDay: integer("ai_chat_per_day").notNull(),
    aiClassifyPerDay: integer("ai_classify_per_day").notNull(),
    aiEmbedPerDay: integer("ai_embed_per_day").notNull(),
    ...timestamps(),
  },
  (t) => [
    check(
      "plan_limits_non_negative",
      sql`${t.priceAmount} >= 0 AND ${t.aiChatPerDay} >= 0 AND ${t.aiClassifyPerDay} >= 0 AND ${t.aiEmbedPerDay} >= 0`,
    ),
  ],
);

/** Use of the app's AI key, per person per local day and metric (FR-B3). */
export const aiUsageTable = pgTable(
  "ai_usage",
  {
    id: idColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    /** The person's local date ("YYYY-MM-DD"). */
    day: text("day").notNull(),
    metric: aiMetricEnum("metric").notNull(),
    count: integer("count").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    unique("ai_usage_user_day_metric_key").on(t.userId, t.day, t.metric),
    index("ai_usage_user_idx").on(t.userId),
    check("ai_usage_count_non_negative", sql`${t.count} >= 0`),
    check("ai_usage_day_format", sql`${t.day} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
  ],
);