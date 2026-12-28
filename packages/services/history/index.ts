/**
 * HistoryService: the log of everything done through the app (ARCHITECTURE §11).
 * `log` is always called with the transaction of the action it records, so the
 * action and its history row commit or roll back together. The History page reads it
 * with `list` and `stats` (T7.1); Undo lives in ./undo.ts (it needs Gmail and Calendar,
 * which themselves write History).
 */
import { and, desc, eq, gte, inArray, lt, or, sql, type SQL, type Tx } from "@repo/database";
import { historyLogTable, userSettingsTable } from "@repo/database/schema";
import { addDays, canonicalTimeZone, dateRange, localDateKey } from "../utils/dates";
import { withUserTx } from "../utils/db-context";
import { decodeCursor, toPage, type Page } from "../utils/pagination";
import { redact } from "../utils/redact";
import {
  actionsIn,
  CATEGORY_OF,
  historyEntrySchema,
  undoPlanSchema,
  UNDO_WINDOW_DAYS,
  type HistoryEntry,
  type HistoryItem,
  type HistoryListInput,
  type HistoryStats,
} from "./model";

type Row = typeof historyLogTable.$inferSelect;

/** Friendly names for the metadata we show under an entry; anything else stays hidden. */
const DETAIL_LABELS: Record<string, string> = {
  threads: "Conversations",
  messages: "Messages",
  label: "Label",
  guests: "Guests",
  notified: "Guests told",
  meet: "Google Meet link",
  app: "App",
  provider: "App",
  model: "Model",
  level: "Priority",
};

function details(metadata: Record<string, unknown>): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  for (const [key, label] of Object.entries(DETAIL_LABELS)) {
    const value = metadata[key];
    if (value === undefined || value === null || value === "") continue;
    if (typeof value === "boolean") out.push({ label, value: value ? "Yes" : "No" });
    else if (typeof value === "number" || typeof value === "string")
      out.push({ label, value: String(value).slice(0, 100) });
  }
  return out;
}

export function undoWindowStart(now = new Date()): Date {
  return new Date(now.getTime() - UNDO_WINDOW_DAYS * 86_400_000);
}

/** Whether History's Undo can run for this row right now. */
export function canUndo(row: Row, now = new Date()): boolean {
  return (
    row.undoable &&
    row.undoneAt === null &&
    row.source !== "system" &&
    row.createdAt >= undoWindowStart(now) &&
    undoPlanSchema.safeParse(row.undoPayload).success
  );
}

function undoWarning(row: Row): string | null {
  const plan = undoPlanSchema.safeParse(row.undoPayload);
  if (!plan.success || plan.data.inverse !== "deleteEvent") return null;
  const guests = Number(row.metadata.guests ?? 0);
  return guests > 0
    ? "This deletes the event, and Google tells your guests it's cancelled."
    : "This deletes the event from your calendar.";
}

export function toItem(row: Row, now = new Date()): HistoryItem {
  return {
    id: row.id,
    action: row.action,
    category: CATEGORY_OF[row.action],
    source: row.source,
    summary: row.summary,
    createdAt: row.createdAt.toISOString(),
    details: details(row.metadata),
    canUndo: canUndo(row, now),
    undoWarning: canUndo(row, now) ? undoWarning(row) : null,
    undoneAt: row.undoneAt?.toISOString() ?? null,
    agentSessionId: row.agentSessionId,
  };
}

class HistoryService {
  async log(tx: Tx, userId: string, entry: HistoryEntry): Promise<{ id: string }> {
    const e = historyEntrySchema.parse(entry);
    const [row] = await tx
      .insert(historyLogTable)
      .values({
        userId,
        action: e.action,
        source: e.source,
        summary: e.summary,
        entityType: e.entityType,
        entityId: e.entityId,
        metadata: redact(e.metadata ?? {}),
        undoable: e.undoable ?? false,
        undoPayload: e.undoPayload,
        agentSessionId: e.agentSessionId,
      })
      .returning({ id: historyLogTable.id });
    if (!row) throw new Error("history insert returned no row");
    return row;
  }

  private async timeZone(tx: Tx, userId: string): Promise<string> {
    const [settings] = await tx
      .select({ timeZone: userSettingsTable.timezone })
      .from(userSettingsTable)
      .where(eq(userSettingsTable.userId, userId));
    // Stored rows may still hold an old name that Postgres no longer knows.
    return canonicalTimeZone(settings?.timeZone ?? "UTC");
  }

  /** Newest first, filtered by kind, who did it and local dates; cursor-paged. */
  async list(userId: string, input: HistoryListInput): Promise<Page<HistoryItem>> {
    const t = historyLogTable;
    return withUserTx(userId, async (tx) => {
      const zone = await this.timeZone(tx, userId);
      const where: (SQL | undefined)[] = [eq(t.userId, userId)];
      if (input.categories?.length) where.push(inArray(t.action, actionsIn(input.categories)));
      if (input.source) where.push(eq(t.source, input.source));
      if (input.from)
        where.push(gte(t.createdAt, sql`(${input.from}::date)::timestamp AT TIME ZONE ${zone}`));
      if (input.to)
        where.push(lt(t.createdAt, sql`((${input.to}::date + 1))::timestamp AT TIME ZONE ${zone}`));
      if (input.cursor) {
        const c = decodeCursor(input.cursor);
        const at = new Date(c.k);
        where.push(or(lt(t.createdAt, at), and(eq(t.createdAt, at), lt(t.id, c.id))));
      }
      const rows = await tx
        .select()
        .from(t)
        .where(and(...where))
        .orderBy(desc(t.createdAt), desc(t.id))
        .limit(input.limit + 1);
      const now = new Date();
      const page = toPage(rows, input.limit, (r) => ({ k: r.createdAt.toISOString(), id: r.id }));
      return { items: page.items.map((r) => toItem(r, now)), nextCursor: page.nextCursor };
    });
  }

  /** Actions per local day and kind for the chart, plus who did them. */
  async stats(userId: string, days: number, now = new Date()): Promise<HistoryStats> {
    const t = historyLogTable;
    return withUserTx(userId, async (tx) => {
      const zone = await this.timeZone(tx, userId);
      const today = localDateKey(now, zone);
      const first = addDays(today, -(days - 1));
      const localDay = sql<string>`to_char(${t.createdAt} AT TIME ZONE ${zone}, 'YYYY-MM-DD')`;
      const rows = await tx
        .select({
          day: localDay,
          action: t.action,
          source: t.source,
          n: sql<number>`count(*)::int`,
        })
        .from(t)
        .where(
          and(
            eq(t.userId, userId),
            gte(t.createdAt, sql`(${first}::date)::timestamp AT TIME ZONE ${zone}`),
          ),
        )
        // By position: the zone is a parameter, so the expression can't be repeated.
        .groupBy(sql`1`, t.action, t.source);
      const byDay = new Map(
        dateRange(first, today).map((date) => [
          date,
          { date, mail: 0, calendar: 0, assistant: 0, apps: 0, account: 0 },
        ]),
      );
      const totals = { you: 0, assistant: 0 };
      for (const r of rows) {
        const day = byDay.get(r.day);
        if (!day) continue;
        day[CATEGORY_OF[r.action]] += r.n;
        if (r.source === "user") totals.you += r.n;
        else if (r.source === "ai") totals.assistant += r.n;
      }
      return { timeZone: zone, days: [...byDay.values()], totals };
    });
  }
}

export default HistoryService;
