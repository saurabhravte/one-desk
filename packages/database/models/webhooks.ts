import { sql } from "drizzle-orm";
import {
  check,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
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

export const scheduledActionKindEnum = pgEnum("scheduled_action_kind", ["send_email"]);
export const scheduledActionStatusEnum = pgEnum("scheduled_action_status", [
  "pending",
  "running",
  "done",
  "cancelled",
  "failed",
]);

/** What a `send_email` action carries: Gmail ids only, never the message itself. */
export type SendEmailPayload = {
  draftId: string;
  /** What kind of message, for the history entry. */
  mode: "new" | "reply" | "replyAll" | "forward";
  /** Gmail thread the reply belongs to, if any. */
  threadId?: string;
  /** mail_uploads rows to delete once the message has gone. */
  uploadIds: string[];
  /** For the history entry: "Sent “subject” to …". */
  subject: string;
  recipients: string[];
};

/**
 * Work that runs later on someone's behalf (ARCHITECTURE §8, §12): today only the
 * undo-send window (T3.3, D84). The row is the source of truth; the pg-boss job only
 * wakes it up. Undo flips `pending` → `cancelled`; the job claims `pending` → `running`
 * atomically, so exactly one of them wins.
 */
export const scheduledActionsTable = pgTable(
  "scheduled_actions",
  {
    id: idColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    kind: scheduledActionKindEnum("kind").notNull(),
    payload: jsonb("payload").$type<SendEmailPayload>().notNull(),
    runAt: timestamp("run_at", { withTimezone: true }).notNull(),
    status: scheduledActionStatusEnum("status").notNull().default("pending"),
    /** A short code ("gmail_refused", …), never provider text or message content. */
    error: text("error"),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    index("scheduled_actions_status_run_at_idx").on(t.status, t.runAt),
    index("scheduled_actions_user_id_idx").on(t.userId),
    check("scheduled_actions_error_length", sql`length(${t.error}) <= 200`),
  ],
);

export type SelectScheduledAction = typeof scheduledActionsTable.$inferSelect;
export type InsertScheduledAction = typeof scheduledActionsTable.$inferInsert;
