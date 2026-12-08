import { sql } from "drizzle-orm";
import { check, index, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { citext, idColumn, randomTokenDefault, timestamps } from "../columns";

export const planEnum = pgEnum("plan", ["free", "pro"]);
export const userRoleEnum = pgEnum("user_role", ["user", "admin"]);

/**
 * One row per Clerk user. No password columns: Clerk owns credentials.
 * Corsair tenant id = `users.id` (D1).
 */
export const usersTable = pgTable(
  "users",
  {
    id: idColumn(),
    clerkId: text("clerk_id").notNull().unique(),
    email: citext("email").notNull().unique(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    imageUrl: text("image_url"),
    plan: planEnum("plan").notNull().default("free"),
    role: userRoleEnum("role").notNull().default("user"),
    // Opaque token for webhook URLs (D14); never an internal id.
    webhookToken: text("webhook_token").notNull().unique().default(randomTokenDefault),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    check("users_clerk_id_not_blank", sql`length(${t.clerkId}) > 0`),
    index("users_last_seen_at_idx").on(t.lastSeenAt),
  ],
);

export type SelectUser = typeof usersTable.$inferSelect;
export type InsertUser = typeof usersTable.$inferInsert;
