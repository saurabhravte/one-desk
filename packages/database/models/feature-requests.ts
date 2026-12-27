import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { idColumn, timestamps } from "../columns";
import { usersTable } from "./user";

export const featureRequestTypeEnum = pgEnum("feature_request_type", [
  "feature",
  "improvement",
  "bug",
]);
export const featureRequestStatusEnum = pgEnum("feature_request_status", [
  "open",
  "planned",
  "in_progress",
  "done",
  "declined",
]);

/**
 * Ideas and problems people send (T7.3), visible to everyone signed in. The author is
 * kept as a short label ("Priya S."); when the account is deleted `user_id` becomes NULL
 * and a trigger clears the label, so the request stays as "Former user" (T7.4, D19).
 * `vote_count` is kept by a trigger on `feature_votes` (migration 0019).
 */
export const featureRequestsTable = pgTable(
  "feature_requests",
  {
    id: idColumn(),
    userId: uuid("user_id").references(() => usersTable.id, { onDelete: "set null" }),
    authorLabel: text("author_label"),
    title: text("title").notNull(),
    details: text("details").notNull().default(""),
    type: featureRequestTypeEnum("type").notNull().default("feature"),
    status: featureRequestStatusEnum("status").notNull().default("open"),
    voteCount: integer("vote_count").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    index("feature_requests_votes_idx").on(t.voteCount.desc(), t.createdAt.desc()),
    index("feature_requests_user_idx").on(t.userId),
    check("feature_requests_title_length", sql`length(${t.title}) BETWEEN 3 AND 120`),
    check("feature_requests_details_length", sql`length(${t.details}) <= 2000`),
    check("feature_requests_vote_count_non_negative", sql`${t.voteCount} >= 0`),
  ],
);

/** One vote per person per request (the primary key makes a double vote impossible). */
export const featureVotesTable = pgTable(
  "feature_votes",
  {
    requestId: uuid("request_id")
      .notNull()
      .references(() => featureRequestsTable.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "feature_votes_pkey", columns: [t.requestId, t.userId] }),
    index("feature_votes_user_idx").on(t.userId),
  ],
);

export type SelectFeatureRequest = typeof featureRequestsTable.$inferSelect;
