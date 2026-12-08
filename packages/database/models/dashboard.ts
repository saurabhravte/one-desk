import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, text } from "drizzle-orm/pg-core";
import { idColumn, timestamps } from "../columns";

/**
 * Daily quotes (global, not user-owned). Seeded from `seed/quotes.json` with
 * public-domain quotes; admin-editable. No quote text lives in source code (Q17).
 */
export const quotesTable = pgTable(
  "quotes",
  {
    id: idColumn(),
    text: text("text").notNull().unique(),
    author: text("author").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    check("quotes_text_length", sql`length(${t.text}) BETWEEN 10 AND 280`),
    check("quotes_author_not_blank", sql`length(${t.author}) > 0`),
    index("quotes_is_active_idx").on(t.isActive),
  ],
);

export type SelectQuote = typeof quotesTable.$inferSelect;
export type InsertQuote = typeof quotesTable.$inferInsert;
