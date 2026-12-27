import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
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

/** Razorpay subscription states we track (Razorpay's own names). */
export const subscriptionStatusEnum = pgEnum("subscription_status", [
  "created",
  "authenticated",
  "active",
  "pending",
  "halted",
  "cancelled",
  "completed",
  "expired",
]);

/**
 * A person's Razorpay subscription (T7.5b, D22). Created when they press Upgrade; its
 * status changes ONLY from verified webhooks. `users.plan` follows it (webhook, app_system).
 */
export const subscriptionsTable = pgTable(
  "subscriptions",
  {
    id: idColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    plan: planEnum("plan").notNull().default("pro"),
    razorpaySubscriptionId: text("razorpay_subscription_id").notNull().unique(),
    status: subscriptionStatusEnum("status").notNull().default("created"),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    index("subscriptions_user_idx").on(t.userId, t.createdAt.desc()),
    check(
      "subscriptions_razorpay_id_format",
      sql`${t.razorpaySubscriptionId} ~ '^sub_[A-Za-z0-9]+$'`,
    ),
  ],
);

export const paymentStatusEnum = pgEnum("payment_status", ["captured", "failed", "refunded"]);

/** Payments Razorpay told us about (webhook only), shown on the billing page. */
export const paymentsTable = pgTable(
  "payments",
  {
    id: idColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    subscriptionId: uuid("subscription_id").references(() => subscriptionsTable.id, {
      onDelete: "set null",
    }),
    razorpayPaymentId: text("razorpay_payment_id").notNull().unique(),
    /** In the smallest unit (paise). */
    amount: integer("amount").notNull(),
    currency: text("currency").notNull(),
    status: paymentStatusEnum("status").notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps(),
  },
  (t) => [
    index("payments_user_idx").on(t.userId, t.paidAt.desc()),
    check("payments_amount_non_negative", sql`${t.amount} >= 0`),
    check("payments_razorpay_id_format", sql`${t.razorpayPaymentId} ~ '^pay_[A-Za-z0-9]+$'`),
  ],
);

export type SelectSubscription = typeof subscriptionsTable.$inferSelect;
export type SelectPayment = typeof paymentsTable.$inferSelect;
