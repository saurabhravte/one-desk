/**
 * DashboardService: everything the /app home shows, in one call (ARCHITECTURE §14a).
 * Greeting and quote come from the user's own data; mail and meetings come from the
 * Gmail (Phase 3) and Calendar (Phase 4) services once those exist.
 */
<<<<<<< HEAD
import { and, asc, count, eq, gte, sql, type Tx } from "@repo/database";
import { historyLogTable, quotesTable, userSettingsTable, usersTable } from "@repo/database/schema";
=======
import { and, asc, count, desc, eq, gt, gte, sql, type SQL, type Tx } from "@repo/database";
import {
  connectedAccountsTable,
  emailPriorityTable,
  emailsTable,
  historyLogTable,
  quotesTable,
  userSettingsTable,
  usersTable,
} from "@repo/database/schema";
>>>>>>> feat(services): import, sync and change Gmail mail
import { withUserTx } from "../utils/db-context";
import {
  addDays,
  dateRange,
  greetingPeriod,
  localDateKey,
  localHour,
  monthBounds,
  startOfWeek,
} from "../utils/dates";
import { NotFoundError } from "../utils/errors";
import type {
  DashboardActivityDay,
  DashboardMail,
  DashboardMeeting,
  DashboardSummary,
} from "./model";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** Rows in the dashboard's mail table and "missed" card. */
const DASHBOARD_MAIL_ROWS = 8;

/** FNV-1a 32-bit: a small, stable hash so the quote pick is the same all day. */
export function stableHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Index of today's quote: per user per local day (PRD FR-D3), spread across users. */
export function quoteIndex(userId: string, localDate: string, total: number): number {
  return total > 0 ? stableHash(`${userId}:${localDate}`) % total : -1;
}

/**
 * Local dates the activity chart needs: this week, this month and the last 14 days
 * (for "vs last week"), as one continuous range.
 */
export function activityRange(today: string, weekStartsOn: number): { start: string; end: string } {
  const week = startOfWeek(today, weekStartsOn);
  const month = monthBounds(today);
  const starts = [week, month.start, addDays(today, -13)].sort();
  const ends = [addDays(week, 6), month.end].sort();
  return { start: starts[0]!, end: ends[ends.length - 1]! };
}

type MailPart = {
  connected: boolean;
  missed: DashboardMail[];
  missedCount: number;
  incoming: DashboardMail[];
  unread: number | null;
  urgent: number | null;
};
type CalendarPart = {
  connected: boolean;
  missed: DashboardMeeting[];
  upcoming: DashboardMeeting[];
  meetingsToday: number | null;
};

export default class DashboardService {
  async summary(userId: string, now: Date = new Date()): Promise<DashboardSummary> {
    return withUserTx(userId, async (tx) => {
      const [person] = await tx
        .select({
          firstName: usersTable.firstName,
          lastSeenAt: usersTable.lastSeenAt,
          timeZone: userSettingsTable.timezone,
          weekStartsOn: userSettingsTable.weekStartsOn,
        })
        .from(usersTable)
        .leftJoin(userSettingsTable, eq(userSettingsTable.userId, usersTable.id))
        .where(eq(usersTable.id, userId))
        .limit(1);
      if (!person) throw new NotFoundError("user");

      const timeZone = person.timeZone ?? "UTC";
      const localDate = localDateKey(now, timeZone);
      const lastSeenAt = person.lastSeenAt ?? null;
      const weekStartsOn = person.weekStartsOn ?? 1;

      const [quote, aiActionsThisWeek, activityDays, mail, calendar] = await Promise.all([
        this.quoteFor(tx, userId, localDate),
        this.aiActionsSince(tx, userId, new Date(now.getTime() - WEEK_MS)),
        this.activity(tx, userId, timeZone, activityRange(localDate, weekStartsOn), now),
<<<<<<< HEAD
        this.mailPart(),
        this.calendarPart(),
=======
        this.mailPart(tx, userId, connected.has("gmail"), lastSeenAt),
        this.calendarPart(connected.has("google_calendar")),
>>>>>>> feat(services): import, sync and change Gmail mail
      ]);

      return {
        greeting: { period: greetingPeriod(localHour(now, timeZone)), firstName: person.firstName },
        timeZone,
        localDate,
        quote,
        lastSeenAt: lastSeenAt?.toISOString() ?? null,
        gmail: { connected: mail.connected },
        calendar: { connected: calendar.connected },
        missed: { mail: mail.missed, meetings: calendar.missed },
        incoming: mail.incoming,
        upcoming: calendar.upcoming,
        stats: {
          unread: mail.unread,
          urgent: mail.urgent,
          meetingsToday: calendar.meetingsToday,
          missedSinceAway: mail.missedCount + calendar.missed.length,
          aiActionsThisWeek,
        },
        activity: { weekStartsOn, days: activityDays },
        updatedAt: now.toISOString(),
      };
    });
  }

  /** Active quotes in a fixed order; today's is picked by a stable hash (no text in code). */
  private async quoteFor(tx: Tx, userId: string, localDate: string) {
    const quotes = await tx
      .select({ text: quotesTable.text, author: quotesTable.author })
      .from(quotesTable)
      .where(eq(quotesTable.isActive, true))
      .orderBy(asc(quotesTable.id));
    const index = quoteIndex(userId, localDate, quotes.length);
    return index >= 0 ? (quotes[index] ?? null) : null;
  }

  /** What the assistant did for this person in the last 7 days (history, source "ai"). */
  private async aiActionsSince(tx: Tx, userId: string, since: Date): Promise<number> {
    const [row] = await tx
      .select({ n: count() })
      .from(historyLogTable)
      .where(
        and(
          eq(historyLogTable.userId, userId),
          eq(historyLogTable.source, "ai"),
          gte(historyLogTable.createdAt, since),
        ),
      );
    return row?.n ?? 0;
  }

  /**
   * History entries per local day and source, filled in so every date in the range is
   * present (future days are 0). Days are cut in the user's time zone.
   */
  private async activity(
    tx: Tx,
    userId: string,
    timeZone: string,
    range: { start: string; end: string },
    now: Date,
  ): Promise<DashboardActivityDay[]> {
    const localDay = sql<string>`to_char(${historyLogTable.createdAt} AT TIME ZONE ${timeZone}, 'YYYY-MM-DD')`;
    const rows = await tx
      .select({ date: localDay, source: historyLogTable.source, n: count() })
      .from(historyLogTable)
      .where(
        and(
          eq(historyLogTable.userId, userId),
          // The range is at most ~7 weeks; this bound keeps the index scan short.
          gte(historyLogTable.createdAt, new Date(now.getTime() - 62 * 24 * 3_600_000)),
          sql`${localDay} BETWEEN ${range.start} AND ${range.end}`,
        ),
      )
      // By position: each use of the time zone is its own bind parameter, so Postgres
      // can't match the expression itself.
      .groupBy(sql`1`, sql`2`);

    const byDate = new Map(
      dateRange(range.start, range.end).map((date) => [date, { date, you: 0, assistant: 0 }]),
    );
    for (const row of rows) {
      const day = byDate.get(row.date);
      if (!day) continue;
      if (row.source === "user") day.you += row.n;
      else if (row.source === "ai") day.assistant += row.n;
    }
    return [...byDate.values()];
  }

  /** Gmail's part. Until Phase 2–3 there is no Gmail connection, so nothing to show. */
  private async mailPart(): Promise<MailPart> {
    return { connected: false, missed: [], incoming: [], unread: null, urgent: null };
  }

<<<<<<< HEAD
  /** Calendar's part. Until Phase 2 and 4 there is no Calendar connection. */
  private async calendarPart(): Promise<CalendarPart> {
    return { connected: false, missed: [], upcoming: [], meetingsToday: null };
=======
  /**
   * Gmail's part, from the emails projection (T3.1). Counts are null until the first
   * import has saved something, so the cards say "Shows up once your mail syncs".
   */
  private async mailPart(
    tx: Tx,
    userId: string,
    connected: boolean,
    lastSeenAt: Date | null,
  ): Promise<MailPart> {
    const empty = {
      connected,
      missed: [],
      missedCount: 0,
      incoming: [],
      unread: null,
      urgent: null,
    };
    if (!connected) return empty;
    const inInbox = and(
      eq(emailsTable.userId, userId),
      eq(emailsTable.isArchived, false),
      eq(emailsTable.isTrashed, false),
    );
    const [counts] = await tx
      .select({
        total: sql<number>`count(*)::int`,
        unread: sql<number>`count(*) filter (where ${emailsTable.isUnread})::int`,
        urgent: sql<number>`count(*) filter (where ${emailsTable.isUnread} and ${emailPriorityTable.level} = 'urgent')::int`,
        missed: lastSeenAt
          ? sql<number>`count(*) filter (where ${emailsTable.receivedAt} > ${lastSeenAt})::int`
          : sql<number>`0`,
      })
      .from(emailsTable)
      .leftJoin(emailPriorityTable, eq(emailPriorityTable.emailId, emailsTable.id))
      .where(inInbox);
    if (!counts || counts.total === 0) return empty;

    const rows = (where: SQL | undefined) =>
      tx
        .select({
          id: emailsTable.id,
          threadId: emailsTable.threadId,
          fromName: emailsTable.fromName,
          fromEmail: emailsTable.fromEmail,
          subject: emailsTable.subject,
          receivedAt: emailsTable.receivedAt,
          priority: emailPriorityTable.level,
        })
        .from(emailsTable)
        .leftJoin(emailPriorityTable, eq(emailPriorityTable.emailId, emailsTable.id))
        .where(and(inInbox, where))
        .orderBy(desc(emailsTable.receivedAt))
        .limit(DASHBOARD_MAIL_ROWS);
    const [incoming, missed] = await Promise.all([
      rows(undefined),
      lastSeenAt ? rows(gt(emailsTable.receivedAt, lastSeenAt)) : Promise.resolve([]),
    ]);
    const toMail = (r: (typeof incoming)[number]): DashboardMail[] =>
      r.fromEmail.includes("@")
        ? [
            {
              id: r.id,
              threadId: r.threadId,
              fromName: r.fromName || null,
              fromEmail: r.fromEmail,
              subject: r.subject,
              receivedAt: r.receivedAt.toISOString(),
              priority: r.priority ?? "normal",
            },
          ]
        : [];
    return {
      connected,
      incoming: incoming.flatMap(toMail),
      missed: missed.flatMap(toMail),
      missedCount: counts.missed,
      unread: counts.unread,
      urgent: counts.urgent,
    };
  }

  /** Calendar's part. Meetings arrive with the Calendar module (Phase 4). */
  private async calendarPart(connected: boolean): Promise<CalendarPart> {
    return { connected, missed: [], upcoming: [], meetingsToday: null };
>>>>>>> feat(services): import, sync and change Gmail mail
  }
}
