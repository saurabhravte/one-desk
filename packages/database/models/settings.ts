import { sql } from "drizzle-orm";
import { boolean, check, jsonb, pgEnum, pgTable, smallint, text, uuid } from "drizzle-orm/pg-core";
import { timestamps } from "../columns";
import { usersTable } from "./user";

export const themeEnum = pgEnum("theme", ["system", "light", "dark"]);
export const calendarViewEnum = pgEnum("calendar_view", ["week", "month"]);

/** One settings row per user (created lazily with the user). */
export const userSettingsTable = pgTable(
  "user_settings",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    theme: themeEnum("theme").notNull().default("system"),
    defaultCalendarView: calendarViewEnum("default_calendar_view").notNull().default("week"),
    // 0 = Sunday … 6 = Saturday
    weekStartsOn: smallint("week_starts_on").notNull().default(1),
    // IANA time zone, server-authoritative (ARCHITECTURE §17)
    timezone: text("timezone").notNull().default("UTC"),
    // true: follow the browser's zone (D64); false: the person chose one in Settings.
    timezoneAuto: boolean("timezone_auto").notNull().default(true),
    undoSendSeconds: smallint("undo_send_seconds").notNull().default(10),
    shortcutsEnabled: boolean("shortcuts_enabled").notNull().default(true),
    customShortcuts: jsonb("custom_shortcuts")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    onboarding: jsonb("onboarding").$type<Record<string, boolean>>().notNull().default({}),
    ...timestamps(),
  },
  (t) => [
    check("user_settings_week_starts_on_range", sql`${t.weekStartsOn} BETWEEN 0 AND 6`),
    check("user_settings_undo_send_seconds_range", sql`${t.undoSendSeconds} BETWEEN 0 AND 30`),
    check("user_settings_timezone_not_blank", sql`length(${t.timezone}) > 0`),
  ],
);

export type SelectUserSettings = typeof userSettingsTable.$inferSelect;
export type InsertUserSettings = typeof userSettingsTable.$inferInsert;
