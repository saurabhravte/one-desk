/**
 * Cursor pagination (RULES §6). A cursor encodes the last row's sort key and id, so
 * pages stay stable while new rows arrive. Cursors are opaque base64url strings.
 */
import { z } from "zod";
import { ValidationError } from "./errors";

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/** Spread into a procedure's input schema. */
export const pageInputSchema = z.object({
  cursor: z.string().min(1).max(512).optional(),
  limit: z.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});
export type PageInput = z.infer<typeof pageInputSchema>;

export const cursorSchema = z.object({
  /** ISO timestamp (or other sortable string) of the last row */
  k: z.string().min(1),
  /** id of the last row (tie-breaker) */
  id: z.uuid(),
});
export type Cursor = z.infer<typeof cursorSchema>;

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodeCursor(value: string): Cursor {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
  } catch (cause) {
    throw new ValidationError(
      `invalid cursor: ${String(cause)}`,
      "That page link is out of date. Reload the list.",
    );
  }
}

export type Page<T> = { items: T[]; nextCursor: string | null };

/**
 * Query `limit + 1` rows, then pass them here: the extra row only tells us whether
 * there is a next page.
 */
export function toPage<T>(rows: T[], limit: number, cursorOf: (row: T) => Cursor): Page<T> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor: rows.length > limit && last !== undefined ? encodeCursor(cursorOf(last)) : null,
  };
}

/** Output schema helper: `pageOutputSchema(itemSchema)`. */
export function pageOutputSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}
