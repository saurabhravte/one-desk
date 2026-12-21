import { sql, type SQL } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { idColumn, timestamps } from "../columns";
import { connectedAccountsTable } from "./integrations";
import { usersTable } from "./user";

/** Postgres full-text vector (generated column below). */
const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

export const priorityLevelEnum = pgEnum("priority_level", ["urgent", "important", "normal", "low"]);
export const prioritySourceEnum = pgEnum("priority_source", ["ai", "user_override"]);

/** One address on a message: `{ name, email }` (name may be empty). */
export type EmailAddress = { name: string; email: string };

/**
 * Our projection of Gmail messages (T3.1, ARCHITECTURE §6, §12.2): typed, indexed and
 * protected by RLS, filled by the import job, sync and our own write paths. Corsair's
 * cache stays the sync source; this is what the UI reads.
 *
 * `body_text` is plain text only (HTML is stripped when projecting) and may be NULL
 * until the thread is first opened (the import fetches headers only).
 */
export const emailsTable = pgTable(
  "emails",
  {
    id: idColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    connectedAccountId: uuid("connected_account_id")
      .notNull()
      .references(() => connectedAccountsTable.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    threadId: text("thread_id").notNull(),
    fromName: text("from_name").notNull().default(""),
    fromEmail: text("from_email").notNull().default(""),
    toRecipients: jsonb("to_recipients").$type<EmailAddress[]>().notNull().default([]),
    cc: jsonb("cc").$type<EmailAddress[]>().notNull().default([]),
    subject: text("subject").notNull().default(""),
    snippet: text("snippet").notNull().default(""),
    bodyText: text("body_text"),
    labelIds: text("label_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    isUnread: boolean("is_unread").notNull().default(false),
    isStarred: boolean("is_starred").notNull().default(false),
    isArchived: boolean("is_archived").notNull().default(false),
    isTrashed: boolean("is_trashed").notNull().default(false),
    hasAttachments: boolean("has_attachments").notNull().default(false),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    searchTsv: tsvector("search_tsv").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('simple', coalesce(subject, '')), 'A') || setweight(to_tsvector('simple', coalesce(from_name, '') || ' ' || coalesce(from_email, '')), 'B') || setweight(to_tsvector('simple', coalesce(snippet, '')), 'C') || setweight(to_tsvector('simple', left(coalesce(body_text, ''), 20000)), 'D')`,
    ),
    ...timestamps(),
  },
  (t) => [
    unique("emails_user_external_key").on(t.userId, t.externalId),
    index("emails_user_received_idx").on(t.userId, t.receivedAt.desc()),
    index("emails_user_thread_idx").on(t.userId, t.threadId),
    index("emails_label_ids_idx").using("gin", t.labelIds),
    index("emails_search_idx").using("gin", t.searchTsv),
    index("emails_user_unread_idx")
      .on(t.userId, t.receivedAt.desc())
      .where(sql`${t.isUnread}`),
    check("emails_subject_len", sql`char_length(${t.subject}) <= 2000`),
  ],
);

/**
 * Priority per email (Phase 5 classifies; people can override). A missing row means
 * "not classified yet", shown as Normal.
 */
export const emailPriorityTable = pgTable(
  "email_priority",
  {
    emailId: uuid("email_id")
      .notNull()
      .references(() => emailsTable.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    level: priorityLevelEnum("level").notNull(),
    reason: text("reason"),
    source: prioritySourceEnum("source").notNull(),
    model: text("model"),
    classifiedAt: timestamp("classified_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ name: "email_priority_pkey", columns: [t.emailId] }),
    index("email_priority_user_level_idx").on(t.userId, t.level),
    check("email_priority_reason_len", sql`char_length(${t.reason}) <= 500`),
  ],
);

/** Raw bytes (attachments). */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

/** Largest single attachment, and largest total per message (see D85). */
export const MAIL_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Attachments on their way into a message (D85): uploaded once, then used every time
 * the draft is rebuilt, and deleted when the message is sent or after a day. Owner-only
 * (RLS); never logged.
 */
export const mailUploadsTable = pgTable(
  "mail_uploads",
  {
    id: idColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    data: bytea("data").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '1 day'`),
    ...timestamps(),
  },
  (t) => [
    index("mail_uploads_user_id_idx").on(t.userId),
    index("mail_uploads_expires_at_idx").on(t.expiresAt),
    check("mail_uploads_filename_length", sql`length(${t.filename}) BETWEEN 1 AND 255`),
    check("mail_uploads_mime_type_length", sql`length(${t.mimeType}) BETWEEN 1 AND 255`),
    check(
      "mail_uploads_size_range",
      sql`${t.size} BETWEEN 0 AND ${sql.raw(String(MAIL_UPLOAD_MAX_BYTES))}`,
    ),
    check("mail_uploads_size_matches", sql`${t.size} = octet_length(${t.data})`),
  ],
);

export type SelectMailUpload = typeof mailUploadsTable.$inferSelect;
export type InsertMailUpload = typeof mailUploadsTable.$inferInsert;