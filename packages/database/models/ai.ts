import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { bytea, idColumn, timestamps } from "../columns";
import { planEnum, usersTable } from "./user";

/** AI providers people can bring a key for (D25). */
export const aiProviderEnum = pgEnum("ai_provider", ["openai", "gemini", "anthropic"]);
export type AiProvider = (typeof aiProviderEnum.enumValues)[number];

/** One model a provider may be used with. "large" models are for people's own keys only (Q15). */
export type AiCatalogModel = { id: string; label: string; tier: "standard" | "large" };

/**
 * Providers are data, not code (ARCHITECTURE §9.1): the Your AI key page and the
 * model allowlist come from here. Seeded by migration; global config, no user data.
 */
export const aiProviderCatalogTable = pgTable(
  "ai_provider_catalog",
  {
    provider: aiProviderEnum("provider").primaryKey(),
    displayName: text("display_name").notNull(),
    /** Where to create a key, shown as help. */
    consoleUrl: text("console_url").notNull(),
    /** What a key starts with ("sk-", "AIza", "sk-ant-"), shown as help and checked. */
    keyPrefix: text("key_prefix").notNull(),
    /** Plan needed to add a key for this provider. */
    requiredPlan: planEnum("required_plan").notNull().default("free"),
    /** Allowed models for people's own keys; the first standard one is the default. */
    models: jsonb("models").$type<AiCatalogModel[]>().notNull(),
    enabled: boolean("enabled").notNull().default(true),
    sortOrder: smallint("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    check("ai_provider_catalog_console_https", sql`${t.consoleUrl} LIKE 'https://%'`),
    check("ai_provider_catalog_models_array", sql`jsonb_typeof(${t.models}) = 'array'`),
  ],
);

/**
 * People's own AI keys (BYOK), AES-256-GCM with AAD `${userId}:${provider}:v${keyVersion}`
 * (SECURITY §5). The plaintext is never stored, returned or logged; last4 only.
 */
export const aiKeysTable = pgTable(
  "ai_keys",
  {
    id: idColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    provider: aiProviderEnum("provider").notNull(),
    ciphertext: bytea("ciphertext").notNull(),
    iv: bytea("iv").notNull(),
    authTag: bytea("auth_tag").notNull(),
    keyVersion: smallint("key_version").notNull(),
    last4: text("last4").notNull(),
    /** Chosen model from the catalog's allowlist; null = the provider's default. */
    model: text("model"),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    unique("ai_keys_user_provider_key").on(t.userId, t.provider),
    check("ai_keys_last4_len", sql`char_length(${t.last4}) BETWEEN 1 AND 4`),
    check("ai_keys_iv_len", sql`octet_length(${t.iv}) = 12`),
    check("ai_keys_tag_len", sql`octet_length(${t.authTag}) = 16`),
    check("ai_keys_key_version", sql`${t.keyVersion} >= 1`),
  ],
);