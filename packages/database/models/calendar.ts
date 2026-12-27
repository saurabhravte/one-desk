import { sql, type SQL } from "drizzle-orm";
import {
  boolean,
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
import { tsvector } from "./gmail";
import { connectedAccountsTable } from "./integrations";
import { usersTable } from "./user";

/** An event as Google keeps it. Cancelled events are deleted from our copy, not stored. */
export const calendarEventStatusEnum = pgEnum("calendar_event_status", ["confirmed", "tentative"]);
/** The person's own answer to an invitation (Google's responseStatus). */
export const calendarResponseEnum = pgEnum("calendar_response", [
  "needs_action",
  "accepted",
  "tentative",
  "declined",
]);

/** One guest on an event. `name` may be empty. */
export type CalendarAttendee = {
  email: string;
  name: string;
  response: "needs_action" | "accepted" | "tentative" | "declined";
  organizer: boolean;
  optional: boolean;
  self: boolean;
};

/**
 * Our projection of Google Calendar events (T4.1, ARCHITECTURE §6, §12.2): the primary
 * calendar, recurring events as their single occurrences. Filled by the import job and
 * by reloading the range a person looks at; this is what the UI reads.
 *
 * Times are instants (timestamptz). An all-day event is stored from 00:00 UTC on its
 * first day to 00:00 UTC on the day after its last (Google's exclusive end date), and
 * shown by date, never converted to another zone.
 */
export const calendarEventsTable = pgTable(
  "calendar_events",
  {
    id: idColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    connectedAccountId: uuid("connected_account_id")
      .notNull()
      .references(() => connectedAccountsTable.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    calendarId: text("calendar_id").notNull().default("primary"),
    title: text("title").notNull().default(""),
    description: text("description"),
    location: text("location").notNull().default(""),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }).notNull(),
    allDay: boolean("all_day").notNull().default(false),
    /** The event's own zone (Google's start.timeZone), when it has one. */
    timezone: text("timezone"),
    attendees: jsonb("attendees").$type<CalendarAttendee[]>().notNull().default([]),
    organizerEmail: text("organizer_email"),
    /** The person organises it (or it's on their calendar with no organiser named). */
    isOrganizer: boolean("is_organizer").notNull().default(true),
    myResponse: calendarResponseEnum("my_response"),
    meetUrl: text("meet_url"),
    htmlLink: text("html_link"),
    status: calendarEventStatusEnum("status").notNull().default("confirmed"),
    recurringEventId: text("recurring_event_id"),
    recurrence: jsonb("recurrence").$type<string[]>(),
    etag: text("etag"),
    /** Words for search (T8.6–T8.8): title first, then place, then description. */
    searchTsv: tsvector("search_tsv").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('simple', coalesce(title, '')), 'A') || setweight(to_tsvector('simple', coalesce(location, '')), 'B') || setweight(to_tsvector('simple', left(coalesce(description, ''), 8192)), 'C')`,
    ),
    ...timestamps(),
  },
  (t) => [
    unique("calendar_events_user_external_key").on(t.userId, t.externalId),
    index("calendar_events_search_idx").using("gin", t.searchTsv),
    index("calendar_events_user_start_idx").on(t.userId, t.startAt),
    check("calendar_events_end_after_start", sql`${t.endAt} >= ${t.startAt}`),
    check("calendar_events_title_len", sql`char_length(${t.title}) <= 1024`),
    check("calendar_events_location_len", sql`char_length(${t.location}) <= 1024`),
    check("calendar_events_description_len", sql`char_length(${t.description}) <= 8192`),
    check(
      "calendar_events_links_https",
      sql`(${t.meetUrl} IS NULL OR ${t.meetUrl} LIKE 'https://%') AND (${t.htmlLink} IS NULL OR ${t.htmlLink} LIKE 'https://%')`,
    ),
  ],
);
