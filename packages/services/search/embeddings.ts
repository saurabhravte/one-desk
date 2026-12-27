/**
 * Embeddings (T8.7): a vector for each email and event, made with the person's own AI
 * (their OpenAI or Gemini key, or OneDesk's on Pro), in the background. The text sent is
 * the same short summary the inbox shows (subject, sender, snippet; event title, place
 * and description), never attachments. Without a provider that offers embeddings
 * (Claude doesn't), nothing is embedded and search uses words only.
 */
import { createHash } from "node:crypto";
import { and, desc, eq, isNull, ne, or } from "@repo/database";
import { calendarEventsTable, embeddingsTable, emailsTable } from "@repo/database/schema";
import { logger } from "@repo/logger";
import type AiService from "../ai";
import { GEMINI_EMBED_MODEL } from "../clients/gemini";
import { EMBED_BATCH, type LlmClient } from "../clients/llm";
import { OPENAI_EMBED_MODEL } from "../clients/openai";
import { withUserTx } from "../utils/db-context";
import { AppError } from "../utils/errors";

/** Batches per job run; more left → the job queues itself again. */
export const BATCHES_PER_RUN = 4;

export function emailText(e: {
  subject: string;
  fromName: string;
  fromEmail: string;
  snippet: string;
}): string {
  return `${e.subject}\n${e.fromName} <${e.fromEmail}>\n${e.snippet}`.slice(0, 2_000);
}

export function eventText(e: { title: string; location: string; description: string | null }) {
  return `${e.title}\n${e.location}\n${(e.description ?? "").slice(0, 1_500)}`.slice(0, 2_000);
}

/** What each provider's vectors are stored as (they can't be compared across models). */
export function embedModelOf(provider: LlmClient["provider"]): string | null {
  if (provider === "openai") return OPENAI_EMBED_MODEL;
  if (provider === "gemini") return `${GEMINI_EMBED_MODEL}@1536`;
  return null;
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 32);

export function toVectorLiteral(v: number[]): string {
  return `[${v.map((n) => (Number.isFinite(n) ? n : 0)).join(",")}]`;
}

type Item = { emailId?: string; eventId?: string; text: string };

class EmbeddingsService {
  constructor(private readonly ai: Pick<AiService, "run">) { }

  /**
   * Embeds up to BATCHES_PER_RUN × EMBED_BATCH items that have no vector for the
   * person's current model. Returns how many were embedded and whether more are left.
   * No AI set up, no embeddings offered, or the daily limit reached: quietly 0.
   */
  async embedNew(userId: string): Promise<{ embedded: number; more: boolean }> {
    let embedded = 0;
    for (let batch = 0; batch < BATCHES_PER_RUN; batch++) {
      let count = 0;
      let full = false;
      try {
        await this.ai.run(userId, "embed", async (client) => {
          if (!client.embed) return;
          const model = embedModelOf(client.provider);
          if (!model) return;
          const items = await this.pending(userId, model);
          full = items.length === EMBED_BATCH;
          if (items.length === 0) return;
          const out = await client.embed(items.map((i) => i.text));
          await withUserTx(userId, async (tx) => {
            for (const [i, item] of items.entries()) {
              const values = {
                userId,
                emailId: item.emailId ?? null,
                eventId: item.eventId ?? null,
                model: out.model,
                contentHash: hash(item.text),
                embedding: out.vectors[i]!,
              };
              await tx
                .insert(embeddingsTable)
                .values(values)
                .onConflictDoUpdate({
                  target: item.emailId ? embeddingsTable.emailId : embeddingsTable.eventId,
                  set: {
                    model: values.model,
                    contentHash: values.contentHash,
                    embedding: values.embedding,
                  },
                });
            }
          });
          count = items.length;
        });
      } catch (error) {
        // No AI, a refused key or today's limit: try again with the next sync.
        if (!(error instanceof AppError)) throw error;
        logger.info("Embeddings skipped", { reason: error.code });
        return { embedded, more: false };
      }
      embedded += count;
      if (!full) return { embedded, more: false };
    }
    return { embedded, more: true };
  }

  private async pending(userId: string, model: string): Promise<Item[]> {
    return withUserTx(userId, async (tx) => {
      const e = embeddingsTable;
      const mails = await tx
        .select({
          id: emailsTable.id,
          subject: emailsTable.subject,
          fromName: emailsTable.fromName,
          fromEmail: emailsTable.fromEmail,
          snippet: emailsTable.snippet,
        })
        .from(emailsTable)
        .leftJoin(e, eq(e.emailId, emailsTable.id))
        .where(
          and(
            eq(emailsTable.userId, userId),
            eq(emailsTable.isTrashed, false),
            or(isNull(e.id), ne(e.model, model)),
          ),
        )
        .orderBy(desc(emailsTable.receivedAt))
        .limit(EMBED_BATCH);
      const items: Item[] = mails.map((m) => ({ emailId: m.id, text: emailText(m) }));
      if (items.length < EMBED_BATCH) {
        const events = await tx
          .select({
            id: calendarEventsTable.id,
            title: calendarEventsTable.title,
            location: calendarEventsTable.location,
            description: calendarEventsTable.description,
          })
          .from(calendarEventsTable)
          .leftJoin(e, eq(e.eventId, calendarEventsTable.id))
          .where(and(eq(calendarEventsTable.userId, userId), or(isNull(e.id), ne(e.model, model))))
          .orderBy(desc(calendarEventsTable.startAt))
          .limit(EMBED_BATCH - items.length);
        items.push(...events.map((ev) => ({ eventId: ev.id, text: eventText(ev) })));
      }
      return items;
    });
  }

  /** The vector for a search's words, or null when meaning search isn't possible now. */
  async embedQuery(
    userId: string,
    text: string,
  ): Promise<{ vector: number[]; model: string } | null> {
    try {
      return await this.ai.run(userId, "embed", async (client) => {
        if (!client.embed) return null;
        const out = await client.embed([text.slice(0, 500)]);
        return { vector: out.vectors[0]!, model: out.model };
      });
    } catch (error) {
      if (error instanceof AppError) return null;
      throw error;
    }
  }
}

export default EmbeddingsService;