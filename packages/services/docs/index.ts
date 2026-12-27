/**
 * Google Docs (T6.3): find documents, read their text, make a new one from Markdown.
 */
import { z } from "zod";
import { type AppClient, arr, driveQuoted, str } from "../apps/shared";

export const docSchema = z.object({
  id: z.string(),
  name: z.string(),
  modifiedAt: z.string().nullable(),
  url: z.string(),
});
export const docsListInputSchema = z.object({ query: z.string().trim().max(200).optional() });
export const docsListOutputSchema = z.object({ items: z.array(docSchema) });

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{10,200}$/, { message: "That isn't a document." });
export const docReadInputSchema = z.object({ documentId: idSchema });
/** Longest text shown or given to the assistant. */
export const DOC_TEXT_MAX = 50_000;
export const docReadOutputSchema = z.object({
  title: z.string(),
  text: z.string(),
  truncated: z.boolean(),
  wordCount: z.number().int().nonnegative(),
  url: z.string(),
});

export const docCreateInputSchema = z.object({
  title: z
    .string()
    .trim()
    .max(200)
    .refine((t) => t.length > 0, { message: "Give the document a title." }),
  markdown: z
    .string()
    .max(100_000)
    .refine((t) => t.trim().length > 0, { message: "Write something first." }),
});
export const docCreateOutputSchema = z.object({ id: z.string(), url: z.string() });

export const docUrl = (id: string) => `https://docs.google.com/document/d/${id}/edit`;

export default class DocsService {
  constructor(private readonly app: AppClient) {}

  async list(userId: string, input: { query?: string | undefined } = {}) {
    const out = await this.app.call(userId, "google_docs", "documents.searchDocuments", {
      pageSize: 25,
      orderBy: "modifiedTime desc",
      ...(input.query
        ? { q: `name contains ${driveQuoted(input.query)} and trashed = false` }
        : {}),
    });
    const items = arr(out, "files")
      .map((f) => {
        const id = str(f, "id");
        return id
          ? {
              id,
              name: str(f, "name") ?? "(untitled)",
              modifiedAt: str(f, "modifiedTime"),
              url: docUrl(id),
            }
          : null;
      })
      .filter((f) => f !== null);
    return { items };
  }

  async read(userId: string, documentId: string) {
    const out = await this.app.call(userId, "google_docs", "documents.getDocumentPlaintext", {
      documentId,
    });
    const text = str(out, "text") ?? "";
    return {
      title: str(out, "title") ?? "(untitled)",
      text: text.slice(0, DOC_TEXT_MAX),
      truncated: text.length > DOC_TEXT_MAX,
      wordCount: Number(str(out, "wordCount") ?? 0) || 0,
      url: docUrl(documentId),
    };
  }

  createCall(input: z.infer<typeof docCreateInputSchema>) {
    return {
      endpoint: "documents.createDocumentMarkdown",
      args: { title: input.title, markdown: input.markdown },
    };
  }

  async create(userId: string, input: z.infer<typeof docCreateInputSchema>) {
    const { endpoint, args } = this.createCall(input);
    const out = await this.app.call(userId, "google_docs", endpoint, args);
    const id = str(out, "documentId");
    if (!id) throw new Error("document id missing");
    await this.app.record(userId, {
      provider: "google_docs",
      operation: "create_doc",
      source: "user",
      summary: `Created the document “${input.title}”`,
      entityId: id,
    });
    return { id, url: docUrl(id) };
  }
}
