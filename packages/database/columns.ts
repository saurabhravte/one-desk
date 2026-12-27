import { sql } from "drizzle-orm";
import { customType, timestamp, uuid } from "drizzle-orm/pg-core";

/** Case-insensitive text (citext extension). */
export const citext = customType<{ data: string }>({
  dataType() {
    return "citext";
  },
});

/** `id uuid PRIMARY KEY DEFAULT gen_random_uuid()` */
export const idColumn = () => uuid("id").primaryKey().defaultRandom();

/**
 * `created_at` / `updated_at` as timestamptz. `updated_at` is kept current by the shared
 * `set_updated_at()` trigger (migration 0002), not by the application.
 */
export const timestamps = () => ({
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** 32 random bytes, base64url: opaque, rotatable token (used for webhook URLs). */
export const randomTokenDefault = sql`replace(replace(rtrim(encode(gen_random_bytes(32), 'base64'), '='), '+', '-'), '/', '_')`;

/** Binary data (Postgres bytea) as a Node Buffer. */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});
