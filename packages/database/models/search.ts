import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uuid, vector } from "drizzle-orm/pg-core";
import { idColumn } from "../columns";
import { calendarEventsTable } from "./calendar";
import { emailsTable } from "./gmail";
import { usersTable } from "./user";

/** All embeddings have this many numbers (OpenAI text-embedding-3-small; Gemini asked for the same). */
export const EMBEDDING_DIMENSIONS = 1536;

/**
 * Meaning-based search (T8.7): one vector per email or event, made from its subject /
 * sender / snippet or title / place / description. `content_hash` says what text it was
 * made from, so a changed item is embedded again; `model` keeps vectors from different
 * models apart (they can't be compared). Deleted with the email or event.
 */
export const embeddingsTable = pgTable(
  "embeddings",
  {
    id: idColumn(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    emailId: uuid("email_id")
      .unique("embeddings_email_key")
      .references(() => emailsTable.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .unique("embeddings_event_key")
      .references(() => calendarEventsTable.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    contentHash: text("content_hash").notNull(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("embeddings_user_idx").on(t.userId, t.model),
    index("embeddings_hnsw_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
    check(
      "embeddings_one_target",
      sql`(${t.emailId} IS NOT NULL)::int + (${t.eventId} IS NOT NULL)::int = 1`,
    ),
  ],
);

export type SelectEmbedding = typeof embeddingsTable.$inferSelect;
