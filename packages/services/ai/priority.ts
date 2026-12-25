/**
 * Priority labels on mail (T5.2, ARCHITECTURE §9.2): the assistant sorts new inbox mail
 * into urgent / important / normal / low (job `classify-mail`), and people can correct
 * it. A correction is never overwritten by the assistant.
 */
import { and, desc, eq, gt, isNull, sql } from "@repo/database";
import { emailPriorityTable, emailsTable } from "@repo/database/schema";
import { logger } from "@repo/logger";
import { z } from "zod";
import type HistoryService from "../history";
import type { PriorityLevel } from "../gmail/model";
import { withUserTx } from "../utils/db-context";
import { NotFoundError } from "../utils/errors";
import type AiService from "./index";
import { AiLimitReachedError, AiUnavailableError } from "./index";
import { CLASSIFY_SCHEMA, CLASSIFY_SYSTEM, untrusted } from "./prompts";

/** Mail newer than this is sorted; older mail stays unlabelled. */
export const CLASSIFY_WINDOW_DAYS = 3;
/** Most emails sorted per job run (newest first); the next sync queues the rest. */
export const CLASSIFY_BATCH = 20;
/** How much of an email the AI reads. */
export const CLASSIFY_BODY_CHARS = 2_000;

const answerSchema = z.object({
  level: z.enum(["urgent", "important", "normal", "low"]),
  reason: z.string().trim().max(500),
});

export type ClassifyOutcome = {
  classified: number;
  /** Why it stopped early: no AI for this person, or today's limit reached. */
  stopped: "no_ai" | "limit" | null;
};

export default class PriorityService {
  constructor(
    private readonly ai: AiService,
    private readonly history: HistoryService,
  ) { }

  /**
   * Sorts the person's newest unlabelled inbox mail (job `classify-mail`). Without
   * a usable AI it quietly does nothing; one email the AI can't answer is skipped.
   */
  async classifyNew(userId: string, now: Date = new Date()): Promise<ClassifyOutcome> {
    const since = new Date(now.getTime() - CLASSIFY_WINDOW_DAYS * 86_400_000);
    const rows = await withUserTx(userId, (tx) =>
      tx
        .select({
          id: emailsTable.id,
          fromName: emailsTable.fromName,
          fromEmail: emailsTable.fromEmail,
          subject: emailsTable.subject,
          snippet: emailsTable.snippet,
          bodyText: emailsTable.bodyText,
        })
        .from(emailsTable)
        .leftJoin(emailPriorityTable, eq(emailPriorityTable.emailId, emailsTable.id))
        .where(
          and(
            eq(emailsTable.userId, userId),
            isNull(emailPriorityTable.emailId),
            eq(emailsTable.isArchived, false),
            eq(emailsTable.isTrashed, false),
            sql`NOT ('SENT' = ANY(${emailsTable.labelIds}))`,
            gt(emailsTable.receivedAt, since),
          ),
        )
        .orderBy(desc(emailsTable.receivedAt))
        .limit(CLASSIFY_BATCH),
    );
    if (rows.length === 0) return { classified: 0, stopped: null };

    const sorted: { emailId: string; level: PriorityLevel; reason: string; model: string }[] = [];
    let stopped: ClassifyOutcome["stopped"] = null;
    for (const row of rows) {
      try {
        const answer = await this.ai.run(userId, "classify", async (client, model) => {
          const out = await client.complete({
            model,
            system: CLASSIFY_SYSTEM,
            maxTokens: 120,
            json: { name: "priority", schema: CLASSIFY_SCHEMA },
            messages: [
              {
                role: "user",
                content: untrusted(
                  "email",
                  [
                    `From: ${row.fromName ? `${row.fromName} <${row.fromEmail}>` : row.fromEmail}`,
                    `Subject: ${row.subject}`,
                    "",
                    (row.bodyText ?? row.snippet).slice(0, CLASSIFY_BODY_CHARS),
                  ].join("\n"),
                ),
              },
            ],
          });
          return { parsed: answerSchema.safeParse(parseJson(out.text)), model };
        });
        if (!answer.parsed.success) {
          logger.warn("Priority answer unreadable; email left unlabelled");
          continue;
        }
        sorted.push({
          emailId: row.id,
          level: answer.parsed.data.level,
          reason: answer.parsed.data.reason.slice(0, 140),
          model: answer.model,
        });
      } catch (error) {
        if (error instanceof AiUnavailableError) {
          stopped = "no_ai";
          break;
        }
        if (error instanceof AiLimitReachedError) {
          stopped = "limit";
          break;
        }
        logger.warn("Priority sorting failed for one email", { error: errorName(error) });
      }
    }
    if (sorted.length === 0) return { classified: 0, stopped };

    await withUserTx(userId, async (tx) => {
      const saved = await tx
        .insert(emailPriorityTable)
        .values(sorted.map((s) => ({ ...s, userId, source: "ai" as const })))
        // A correction made meanwhile wins.
        .onConflictDoNothing()
        .returning({ level: emailPriorityTable.level });
      if (saved.length === 0) return;
      const urgent = saved.filter((s) => s.level === "urgent").length;
      // One history line per run, not per email (ARCHITECTURE §11).
      await this.history.log(tx, userId, {
        action: "priority_assigned",
        source: "ai",
        summary: `Sorted ${saved.length} new ${saved.length === 1 ? "email" : "emails"} by priority${urgent ? ` (${urgent} urgent)` : ""}`,
        entityType: "email",
        metadata: { count: saved.length, urgent },
      });
    });
    return { classified: sorted.length, stopped };
  }

  /** The person's own label for a conversation; the assistant won't change it. */
  async setPriority(
    userId: string,
    threadId: string,
    level: PriorityLevel,
  ): Promise<{ level: PriorityLevel; count: number }> {
    return withUserTx(userId, async (tx) => {
      const messages = await tx
        .select({ id: emailsTable.id, subject: emailsTable.subject })
        .from(emailsTable)
        .where(and(eq(emailsTable.userId, userId), eq(emailsTable.threadId, threadId)))
        .orderBy(desc(emailsTable.receivedAt));
      if (messages.length === 0) throw new NotFoundError("conversation");
      const values = {
        level,
        source: "user_override" as const,
        reason: "You chose this",
        model: null,
        classifiedAt: new Date(),
      };
      await tx
        .insert(emailPriorityTable)
        .values(messages.map((m) => ({ ...values, emailId: m.id, userId })))
        .onConflictDoUpdate({ target: emailPriorityTable.emailId, set: values });
      await this.history.log(tx, userId, {
        action: "priority_overridden",
        source: "user",
        summary: `Marked “${messages[0]!.subject || "(no subject)"}” as ${LEVEL_WORD[level]}`,
        entityType: "email_thread",
        entityId: threadId,
        metadata: { level },
      });
      return { level, count: messages.length };
    });
  }
}

const LEVEL_WORD: Record<PriorityLevel, string> = {
  urgent: "urgent",
  important: "important",
  normal: "normal",
  low: "low priority",
};

/** The model's JSON (some wrap it in a code fence). */
export function parseJson(text: string): unknown {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}