import { index, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { idColumn, timestamps } from "../columns";
import { usersTable } from "./user";

export const webhookProviderEnum = pgEnum("webhook_provider", ["clerk", "corsair", "razorpay"]);
export const webhookStatusEnum = pgEnum("webhook_status", [
  "received",
  "processed",
  "failed",
  "skipped",
]);

/**
 * Idempotency log for every incoming webhook: insert first
 * (`ON CONFLICT (provider, event_id) DO NOTHING`), then process.
 * Only `app_system` reads or writes this table.
 */
export const webhookEventsTable = pgTable(
  "webhook_events",
  {
    id: idColumn(),
    provider: webhookProviderEnum("provider").notNull(),
    eventId: text("event_id").notNull(),
    userId: uuid("user_id").references(() => usersTable.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    status: webhookStatusEnum("status").notNull().default("received"),
    error: text("error"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    unique("webhook_events_provider_event_id_unique").on(t.provider, t.eventId),
    index("webhook_events_status_created_idx").on(t.status, t.createdAt),
    index("webhook_events_user_id_idx").on(t.userId),
  ],
);

export type SelectWebhookEvent = typeof webhookEventsTable.$inferSelect;
export type InsertWebhookEvent = typeof webhookEventsTable.$inferInsert;
