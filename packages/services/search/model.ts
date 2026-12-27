import { z } from "zod";

const day = z.iso.date();

/**
 * Friendly filters (T8.6): people pick these; they never type search operators. The
 * text is plain words (anything that looks like an operator is treated as a word).
 */
export const searchInputSchema = z
  .object({
    text: z.string().trim().max(200).default(""),
    scope: z.enum(["all", "mail", "events"]).default("all"),
    from: z.string().trim().max(200).optional(),
    after: day.optional(),
    before: day.optional(),
    hasAttachment: z.boolean().optional(),
    unread: z.boolean().optional(),
    label: z
      .object({ id: z.string().min(1).max(200), name: z.string().min(1).max(200) })
      .optional(),
    limit: z.number().int().min(1).max(50).default(20),
  })
  .refine((v) => !v.after || !v.before || v.after <= v.before, {
    message: "The start date must be on or before the end date.",
    path: ["before"],
  })
  .refine(
    (v) =>
      v.text.length > 0 ||
      Boolean(v.from || v.after || v.before || v.hasAttachment || v.unread || v.label),
    { message: "Type something to search for, or pick a filter.", path: ["text"] },
  );
export type SearchInput = z.infer<typeof searchInputSchema>;

/** Which search found a result: words (full text), meaning (vectors) or Gmail itself. */
export const searchSourceSchema = z.enum(["words", "meaning", "gmail"]);

export const searchResultSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("mail"),
    key: z.string(),
    /** OneDesk's copy, or null for an older message found only in Gmail. */
    id: z.uuid().nullable(),
    threadId: z.string(),
    subject: z.string(),
    from: z.string(),
    snippet: z.string(),
    at: z.string(),
    unread: z.boolean(),
    sources: z.array(searchSourceSchema),
  }),
  z.object({
    kind: z.literal("event"),
    key: z.string(),
    id: z.uuid(),
    title: z.string(),
    location: z.string(),
    startAt: z.string(),
    endAt: z.string(),
    allDay: z.boolean(),
    sources: z.array(searchSourceSchema),
  }),
]);
export type SearchResult = z.infer<typeof searchResultSchema>;

export const searchOutputSchema = z.object({
  results: z.array(searchResultSchema),
  /** Plain-language notes: "Searching by meaning needs an OpenAI or Gemini key", … */
  notes: z.array(z.string()),
  tookMs: z.number().int(),
});
export type SearchOutput = z.infer<typeof searchOutputSchema>;
