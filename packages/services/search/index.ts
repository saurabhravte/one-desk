/**
 * Search (T8.6–T8.8): one box over mail and events, three ways at once, merged by
 * reciprocal rank fusion:
 * - words: Postgres full-text search on OneDesk's copy (`search_tsv`);
 * - meaning: vectors (`embeddings`, HNSW with iterative scan so filters still return
 *   enough rows), when the person's AI offers embeddings;
 * - Gmail: the same filters compiled to a Gmail query, for mail older than the import.
 * Everything runs as the person (row-level security); Gmail is skipped after 2.5 s.
 */
import {
  and,
  arrayContains,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lt,
  or,
  sql,
  type SQL,
} from "@repo/database";
import {
  calendarEventsTable,
  connectedAccountsTable,
  embeddingsTable,
  emailsTable,
  userSettingsTable,
} from "@repo/database/schema";
import { logger } from "@repo/logger";
import { getCorsair, type CorsairGateway } from "../clients/corsair";
import { parseMessage } from "../gmail/parse";
import { withUserTx } from "../utils/db-context";
import { canonicalTimeZone } from "../utils/dates";
import type EmbeddingsService from "./embeddings";
import { toVectorLiteral } from "./embeddings";
import type { SearchInput, SearchOutput, SearchResult } from "./model";
import { compileGmailQuery, fuse, plainWords } from "./query";

type Item =
  | Omit<Extract<SearchResult, { kind: "mail" }>, "sources">
  | Omit<Extract<SearchResult, { kind: "event" }>, "sources">;

/** Rows each way brings to the merge. */
const PER_SOURCE = 40;
/** Cosine distance above which a "meaning" match is noise. */
const MAX_DISTANCE = 0.75;
export const GMAIL_TIMEOUT_MS = 2_500;
/** Older messages found only in Gmail that we fetch details for. */
const GMAIL_EXTRA = 10;

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

function mailItem(m: {
  id: string | null;
  externalId: string;
  threadId: string;
  subject: string;
  fromName: string;
  fromEmail: string;
  snippet: string;
  receivedAt: Date;
  isUnread: boolean;
}): Item {
  return {
    kind: "mail",
    key: `mail:${m.externalId}`,
    id: m.id,
    threadId: m.threadId,
    subject: m.subject,
    from: m.fromName || m.fromEmail,
    snippet: m.snippet,
    at: m.receivedAt.toISOString(),
    unread: m.isUnread,
  };
}

function eventItem(e: {
  id: string;
  title: string;
  location: string;
  startAt: Date;
  endAt: Date;
  allDay: boolean;
}): Item {
  return {
    kind: "event",
    key: `event:${e.id}`,
    id: e.id,
    title: e.title,
    location: e.location,
    startAt: e.startAt.toISOString(),
    endAt: e.endAt.toISOString(),
    allDay: e.allDay,
  };
}

const MAIL_COLUMNS = {
  id: emailsTable.id,
  externalId: emailsTable.externalId,
  threadId: emailsTable.threadId,
  subject: emailsTable.subject,
  fromName: emailsTable.fromName,
  fromEmail: emailsTable.fromEmail,
  snippet: emailsTable.snippet,
  receivedAt: emailsTable.receivedAt,
  isUnread: emailsTable.isUnread,
};
const EVENT_COLUMNS = {
  id: calendarEventsTable.id,
  title: calendarEventsTable.title,
  location: calendarEventsTable.location,
  startAt: calendarEventsTable.startAt,
  endAt: calendarEventsTable.endAt,
  allDay: calendarEventsTable.allDay,
};

class SearchService {
  constructor(
    private readonly embeddings: Pick<EmbeddingsService, "embedQuery">,
    private readonly corsair: () => CorsairGateway | null = getCorsair,
  ) {}

  async search(userId: string, input: SearchInput): Promise<SearchOutput> {
    const started = performance.now();
    const notes: string[] = [];
    const words = plainWords(input.text);
    const mailOnly = Boolean(input.from || input.hasAttachment || input.unread || input.label);
    const wantMail = input.scope !== "events";
    const wantEvents = input.scope !== "mail" && !mailOnly;

    const [byWords, byMeaning, inGmail] = await Promise.all([
      this.byWords(userId, input, words, wantMail, wantEvents),
      words ? this.byMeaning(userId, input, words, wantMail, wantEvents, notes) : [],
      wantMail ? this.inGmail(userId, input, notes) : [],
    ]);
    const merged = fuse([
      { source: "words", items: byWords },
      { source: "meaning", items: byMeaning },
      { source: "gmail", items: inGmail },
    ]).slice(0, input.limit);
    return {
      results: merged.map(({ item, sources }) => ({ ...item, sources }) as SearchResult),
      notes,
      tookMs: Math.round(performance.now() - started),
    };
  }

  /** Mail filters as SQL (dates are the person's local days). */
  private mailFilters(input: SearchInput, zone: string): SQL[] {
    const m = emailsTable;
    const where: SQL[] = [eq(m.isTrashed, false)];
    if (input.from) {
      const like = `%${escapeLike(input.from)}%`;
      where.push(or(ilike(m.fromEmail, like), ilike(m.fromName, like))!);
    }
    if (input.after)
      where.push(gte(m.receivedAt, sql`(${input.after}::date)::timestamp AT TIME ZONE ${zone}`));
    if (input.before)
      where.push(
        lt(m.receivedAt, sql`((${input.before}::date + 1))::timestamp AT TIME ZONE ${zone}`),
      );
    if (input.hasAttachment) where.push(eq(m.hasAttachments, true));
    if (input.unread) where.push(eq(m.isUnread, true));
    if (input.label) where.push(arrayContains(m.labelIds, [input.label.id]));
    return where;
  }

  private eventFilters(input: SearchInput, zone: string): SQL[] {
    const e = calendarEventsTable;
    const where: SQL[] = [];
    if (input.after)
      where.push(gte(e.endAt, sql`(${input.after}::date)::timestamp AT TIME ZONE ${zone}`));
    if (input.before)
      where.push(lt(e.startAt, sql`((${input.before}::date + 1))::timestamp AT TIME ZONE ${zone}`));
    return where;
  }

  private async zone(userId: string, tx: Parameters<Parameters<typeof withUserTx>[1]>[0]) {
    const [s] = await tx
      .select({ zone: userSettingsTable.timezone })
      .from(userSettingsTable)
      .where(eq(userSettingsTable.userId, userId));
    // Stored rows may still hold an old name that Postgres no longer knows.
    return canonicalTimeZone(s?.zone ?? "UTC");
  }

  private async byWords(
    userId: string,
    input: SearchInput,
    words: string,
    wantMail: boolean,
    wantEvents: boolean,
  ): Promise<Item[]> {
    return withUserTx(userId, async (tx) => {
      const zone = await this.zone(userId, tx);
      const out: Item[] = [];
      const query = words ? sql`plainto_tsquery('simple', ${words})` : null;
      if (wantMail) {
        const m = emailsTable;
        const rows = await tx
          .select(MAIL_COLUMNS)
          .from(m)
          .where(
            and(
              eq(m.userId, userId),
              ...this.mailFilters(input, zone),
              query ? sql`${m.searchTsv} @@ ${query}` : undefined,
            ),
          )
          .orderBy(
            ...(query
              ? [sql`ts_rank(${m.searchTsv}, ${query}) DESC`, desc(m.receivedAt)]
              : [desc(m.receivedAt)]),
          )
          .limit(PER_SOURCE);
        out.push(...rows.map(mailItem));
      }
      if (wantEvents && query) {
        const e = calendarEventsTable;
        const rows = await tx
          .select(EVENT_COLUMNS)
          .from(e)
          .where(
            and(
              eq(e.userId, userId),
              ...this.eventFilters(input, zone),
              sql`${e.searchTsv} @@ ${query}`,
            ),
          )
          .orderBy(sql`ts_rank(${e.searchTsv}, ${query}) DESC`, desc(e.startAt))
          .limit(PER_SOURCE);
        // Interleave so neither kind crowds the other out before the merge.
        const merged: Item[] = [];
        for (let i = 0; i < Math.max(out.length, rows.length); i++) {
          if (out[i]) merged.push(out[i]!);
          if (rows[i]) merged.push(eventItem(rows[i]!));
        }
        return merged;
      }
      return out;
    });
  }

  private async byMeaning(
    userId: string,
    input: SearchInput,
    words: string,
    wantMail: boolean,
    wantEvents: boolean,
    notes: string[],
  ): Promise<Item[]> {
    const q = await this.embeddings.embedQuery(userId, words);
    if (!q) {
      notes.push(
        "Searching by meaning needs an OpenAI or Gemini key (or Pro), so these results match your words.",
      );
      return [];
    }
    const vector = toVectorLiteral(q.vector);
    return withUserTx(userId, async (tx) => {
      // Filters (person, model, dates…) shouldn't starve the index: keep scanning (T8.7).
      await tx.execute(sql`SET LOCAL hnsw.iterative_scan = relaxed_order`);
      await tx.execute(sql`SET LOCAL hnsw.ef_search = 100`);
      const zone = await this.zone(userId, tx);
      const x = embeddingsTable;
      const distance = sql<number>`${x.embedding} <=> ${vector}::vector`;
      const scored: { item: Item; distance: number }[] = [];
      if (wantMail) {
        const rows = await tx
          .select({ ...MAIL_COLUMNS, distance })
          .from(x)
          .innerJoin(emailsTable, eq(emailsTable.id, x.emailId))
          .where(and(eq(x.userId, userId), eq(x.model, q.model), ...this.mailFilters(input, zone)))
          .orderBy(distance)
          .limit(PER_SOURCE);
        scored.push(...rows.map((r) => ({ item: mailItem(r), distance: r.distance })));
      }
      if (wantEvents) {
        const rows = await tx
          .select({ ...EVENT_COLUMNS, distance })
          .from(x)
          .innerJoin(calendarEventsTable, eq(calendarEventsTable.id, x.eventId))
          .where(and(eq(x.userId, userId), eq(x.model, q.model), ...this.eventFilters(input, zone)))
          .orderBy(distance)
          .limit(PER_SOURCE);
        scored.push(...rows.map((r) => ({ item: eventItem(r), distance: r.distance })));
      }
      return scored
        .filter((s) => s.distance <= MAX_DISTANCE)
        .sort((a, b) => a.distance - b.distance)
        .slice(0, PER_SOURCE)
        .map((s) => s.item);
    });
  }

  /** Gmail itself, for older mail; skipped quietly when not connected or slow. */
  private async inGmail(userId: string, input: SearchInput, notes: string[]): Promise<Item[]> {
    const gateway = this.corsair();
    if (!gateway) return [];
    const { account, zone } = await withUserTx(userId, async (tx) => {
      const [row] = await tx
        .select({ status: connectedAccountsTable.status })
        .from(connectedAccountsTable)
        .where(
          and(
            eq(connectedAccountsTable.userId, userId),
            eq(connectedAccountsTable.provider, "gmail"),
          ),
        );
      return { account: row, zone: await this.zone(userId, tx) };
    });
    if (account?.status !== "connected") return [];
    // Dates are days where the person is (Gmail would read them in Pacific time).
    const q = compileGmailQuery(input, zone);
    if (!q) return [];
    const work = (async () => {
      const { ids } = await gateway.gmail.listMessageIds(userId, { q, maxResults: 20 });
      if (ids.length === 0) return [];
      const local = await withUserTx(userId, (tx) =>
        tx
          .select(MAIL_COLUMNS)
          .from(emailsTable)
          .where(
            and(
              eq(emailsTable.userId, userId),
              inArray(
                emailsTable.externalId,
                ids.map((i) => i.id),
              ),
            ),
          ),
      );
      const byId = new Map(local.map((r) => [r.externalId, r]));
      const missing = ids.filter((i) => !byId.has(i.id)).slice(0, GMAIL_EXTRA);
      const fetched = await Promise.all(
        missing.map(async (i) => {
          try {
            return parseMessage(await gateway.gmail.getMessage(userId, i.id, "metadata"), false);
          } catch {
            return null;
          }
        }),
      );
      const extra = new Map(fetched.filter((p) => p !== null).map((p) => [p!.externalId, p!]));
      return ids.flatMap((i) => {
        const row = byId.get(i.id);
        if (row) return [mailItem(row)];
        const p = extra.get(i.id);
        return p && !p.isTrashed ? [mailItem({ ...p, id: null })] : [];
      });
    })();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), GMAIL_TIMEOUT_MS);
    });
    try {
      const result = await Promise.race([work, timeout]);
      if (result === "timeout") {
        notes.push("Gmail took too long to answer, so older mail may be missing.");
        work.catch(() => undefined);
        return [];
      }
      return result;
    } catch (error) {
      logger.warn("Gmail search failed", { error: (error as Error).name });
      notes.push("Gmail couldn't be searched just now, so older mail may be missing.");
      return [];
    } finally {
      clearTimeout(timer);
    }
  }
}

export default SearchService;
