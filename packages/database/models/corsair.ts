import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Corsair's own tables, exactly as documented for corsair 0.2 (docs.corsair.dev
 * concepts/database, cross-checked with the package's zod row schemas on 2026-12-07),
 * plus our indexes. Only Corsair (role `app_corsair`) and `app_system` (account
 * deletion) touch them. No RLS: Corsair scopes by `tenant_id` (= users.id as text),
 * which has no FK, so account deletion removes these rows explicitly.
 */
const corsairTimestamps = () => ({
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const corsairIntegrationsTable = pgTable("corsair_integrations", {
  id: text("id").primaryKey(),
  ...corsairTimestamps(),
  name: text("name").notNull(),
  config: jsonb("config").notNull().default({}),
  dek: text("dek"),
});

export const corsairAccountsTable = pgTable(
  "corsair_accounts",
  {
    id: text("id").primaryKey(),
    ...corsairTimestamps(),
    tenantId: text("tenant_id").notNull(),
    integrationId: text("integration_id")
      .notNull()
      .references(() => corsairIntegrationsTable.id),
    config: jsonb("config").notNull().default({}),
    dek: text("dek"),
  },
  (t) => [index("corsair_accounts_tenant_integration_idx").on(t.tenantId, t.integrationId)],
);

export const corsairEntitiesTable = pgTable(
  "corsair_entities",
  {
    id: text("id").primaryKey(),
    ...corsairTimestamps(),
    accountId: text("account_id")
      .notNull()
      .references(() => corsairAccountsTable.id),
    entityId: text("entity_id").notNull(),
    entityType: text("entity_type").notNull(),
    version: text("version").notNull(),
    data: jsonb("data").notNull().default({}),
  },
  (t) => [
    index("corsair_entities_account_type_entity_idx").on(t.accountId, t.entityType, t.entityId),
  ],
);

export const corsairEventsTable = pgTable(
  "corsair_events",
  {
    id: text("id").primaryKey(),
    ...corsairTimestamps(),
    accountId: text("account_id")
      .notNull()
      .references(() => corsairAccountsTable.id),
    eventType: text("event_type").notNull(),
    payload: jsonb("payload").notNull().default({}),
    status: text("status"),
  },
  (t) => [
    index("corsair_events_account_type_created_idx").on(t.accountId, t.eventType, t.createdAt),
  ],
);

export const corsairPermissionsTable = pgTable(
  "corsair_permissions",
  {
    id: text("id").primaryKey(),
    ...corsairTimestamps(),
    token: text("token").notNull(),
    plugin: text("plugin").notNull(),
    endpoint: text("endpoint").notNull(),
    args: text("args").notNull(),
    tenantId: text("tenant_id").notNull(),
    status: text("status")
      .notNull()
      .default(sql`'pending'`),
    // Corsair stores this as text (ISO string), not timestamptz.
    expiresAt: text("expires_at").notNull(),
    error: text("error"),
  },
  (t) => [
    index("corsair_permissions_token_idx").on(t.token),
    index("corsair_permissions_tenant_idx").on(t.tenantId),
  ],
);
