import { sql } from "drizzle-orm";
import { check, index, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { idColumn, timestamps } from "../columns";
import { usersTable } from "./user";

/** Apps OneDesk can connect (ARCHITECTURE §12.1). Phase 2 wires gmail + google_calendar. */
export const providerEnum = pgEnum("provider", [
  "gmail",
  "google_calendar",
  "google_meet",
  "google_drive",
  "google_sheets",
  "google_docs",
  "slack",
  "github",
  "jira",
]);

/**
 * not_connected: never connected · connecting: sent to the Hub, not back yet ·
 * connected · needs_reconnect: it worked before and the grant stopped working ·
 * error · disconnected: the person disconnected it here.
 */
export const integrationStatusEnum = pgEnum("integration_status", [
  "not_connected",
  "connecting",
  "connected",
  "needs_reconnect",
  "error",
  "disconnected",
]);

/**
 * One row per person and app: our view of the connection (T2.3). Corsair keeps the
 * credentials (encrypted) in corsair_accounts; this row holds status, the
 * address shown in the UI, the pending connect's return address and sync times.
 * Never tokens.
 */
export const connectedAccountsTable = pgTable(
  "connected_accounts",
  {
    id: idColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    provider: providerEnum("provider").notNull(),
    status: integrationStatusEnum("status").notNull().default("not_connected"),
    accountEmail: text("account_email"),
    corsairAccountId: text("corsair_account_id"),
    scopes: text("scopes")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    // Where to send the person after the Hub brings them back (allowlisted; D75).
    returnTo: text("return_to"),
    connectStartedAt: timestamp("connect_started_at", { withTimezone: true }),
    connectedAt: timestamp("connected_at", { withTimezone: true }),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastWebhookAt: timestamp("last_webhook_at", { withTimezone: true }),
    watchExpiresAt: timestamp("watch_expires_at", { withTimezone: true }),
    // Set when the first import (Gmail 90 days / 2,000 messages) finished (T2.6).
    backfilledAt: timestamp("backfilled_at", { withTimezone: true }),
    // Plain words safe to show the person; never a raw provider error.
    errorMessage: text("error_message"),
    ...timestamps(),
  },
  (t) => [
    unique("connected_accounts_user_provider_key").on(t.userId, t.provider),
    index("connected_accounts_user_status_idx").on(t.userId, t.status),
    check("connected_accounts_return_to_len", sql`char_length(${t.returnTo}) <= 2048`),
    check("connected_accounts_error_len", sql`char_length(${t.errorMessage}) <= 500`),
  ],
);
