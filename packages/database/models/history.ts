import { boolean, index, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { idColumn, timestamps } from "../columns";
import { agentSessionsTable } from "./ai";
import { usersTable } from "./user";

export const historyActionEnum = pgEnum("history_action", [
  "email_sent",
  "email_replied",
  "email_forwarded",
  "email_archived",
  "email_unarchived",
  "email_labeled",
  "email_unlabeled",
  "email_trashed",
  "email_restored",
  "email_read_changed",
  "draft_saved",
  "event_created",
  "event_updated",
  "event_deleted",
  "invite_sent",
  "ai_session_started",
  "ai_action",
  "app_action",
  "priority_assigned",
  "priority_overridden",
  "filter_applied",
  "integration_connected",
  "integration_disconnected",
  "login",
  "logout",
  "session_revoked",
  "settings_changed",
  "ai_key_added",
  "ai_key_removed",
  "feature_requested",
  "plan_changed",
  "undo",
]);

export const historySourceEnum = pgEnum("history_source", ["user", "ai", "system"]);

/**
 * Everything done through the app. Written in the same transaction as the action
 * (`HistoryService.log(tx, …)`). `agent_session_id` links what the assistant did to
 * its conversation (SET NULL when the conversation is deleted).
 */
export const historyLogTable = pgTable(
  "history_log",
  {
    id: idColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    action: historyActionEnum("action").notNull(),
    source: historySourceEnum("source").notNull(),
    summary: text("summary").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    // Redacted: never tokens, keys or email bodies.
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    undoable: boolean("undoable").notNull().default(false),
    undoPayload: jsonb("undo_payload").$type<Record<string, unknown>>(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    agentSessionId: uuid("agent_session_id").references(() => agentSessionsTable.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (t) => [
    index("history_log_user_created_idx").on(t.userId, t.createdAt.desc()),
    index("history_log_user_action_created_idx").on(t.userId, t.action, t.createdAt.desc()),
  ],
);

export type SelectHistoryLog = typeof historyLogTable.$inferSelect;
export type InsertHistoryLog = typeof historyLogTable.$inferInsert;
