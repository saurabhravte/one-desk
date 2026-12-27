/**
 * CalendarService (T4.1, T4.2 reading, T2.6 Calendar import; ARCHITECTURE §6).
 *
 * Reads come from our `calendar_events` projection: Google's primary calendar, with
 * recurring events as their single occurrences. Google is reached only through the
 * Corsair gateway. Events arrive two ways:
 * - the first import (job `calendar-import`): 30 days back, 180 ahead;
 * - reloading the range a person looks at (`sync`): the saved copy shows at once, then
 *   that range is read again from Google and our copy brought in line, new, changed
 *   and removed events alike. This needs no sync token (the plugin has none) and keeps
 *   recurring events right however a series was changed.
 */
import { randomUUID } from "node:crypto";
import { and, eq, gt, inArray, lt, notInArray, or, sql, type Tx } from "@repo/database";
import {
  calendarEventsTable,
  connectedAccountsTable,
  userSettingsTable,
} from "@repo/database/schema";
import { logger } from "@repo/logger";
import {
  getCorsair,
  type CalendarApiEvent,
  type CorsairGateway,
  type SendUpdates,
} from "../clients/corsair";
import type HistoryService from "../history";
import type IntegrationsService from "../integrations";
import { httpStatus } from "../gmail";
import { withUserTx } from "../utils/db-context";
import {
  AppError,
  ForbiddenError,
  IntegrationNotConnectedError,
  UpstreamError,
  ValidationError,
} from "../utils/errors";
import { enqueueJob } from "../utils/jobs";
import {
  eventFieldsSchema,
  rangeInputSchema,
  type EventFields,
  type EventFieldsInput,
  type CalendarPreferences,
  type CalendarSyncOutput,
  type CalendarSyncState,
  type CalendarView,
  type EventDetail,
  type EventSummary,
  type RangeInput,
  type RangeOutput,
} from "./model";
import { parseEvent, type ParsedEvent } from "./parse";

/** First import window (ARCHITECTURE §6, Q6). */
export const IMPORT_DAYS_BACK = 30;
export const IMPORT_DAYS_AHEAD = 180;
/** Don't reload the same range again within this window (page open, focus, prefetch). */
export const SYNC_THROTTLE_MS = 60_000;
/** Pages of 250 read per reload; a range with more is saved but not pruned. */
const MAX_PAGES = 10;
/** Most events one range answer carries. */
const MAX_EVENTS = 2_000;
/**
 * All-day events are stored at 00:00 UTC and shown by date in the person's zone, which
 * may be up to 14 h either side of UTC. Ranges are widened by this much for them.
 */
const ZONE_MARGIN_MS = 14 * 3_600_000;
const DAY_MS = 86_400_000;

type Account = typeof connectedAccountsTable.$inferSelect;
type EventRow = typeof calendarEventsTable.$inferSelect;

export class EventNotFoundError extends AppError {
  readonly code = "NOT_FOUND";
  constructor() {
    super("event not found", "That event isn't in your calendar any more.");
  }
}

export default class CalendarService {
  /** userId|from|to → when that range was last reloaded (per API instance). */
  private readonly reloadedAt = new Map<string, number>();

  constructor(
    private readonly history: HistoryService,
    private readonly integrations: IntegrationsService,
    private readonly corsair: () => CorsairGateway | null = getCorsair,
  ) {}

  // ── reading ───────────────────────────────────────────────────────────────

  /** Events overlapping [from, to), earliest first, from our copy. */
  async range(userId: string, input: RangeInput): Promise<RangeOutput> {
    const { from, to } = parseRange(input);
    return withUserTx(userId, async (tx) => {
      const account = await this.account(tx, userId);
      const rows = await tx
        .select()
        .from(calendarEventsTable)
        .where(and(eq(calendarEventsTable.userId, userId), overlaps(from, to)))
        .orderBy(calendarEventsTable.startAt, calendarEventsTable.endAt)
        .limit(MAX_EVENTS);
      return { events: rows.map(summary), sync: syncState(account) };
    });
  }

  /** One event, with its guests and description. */
  async event(userId: string, id: string): Promise<EventDetail> {
    const [row] = await withUserTx(userId, (tx) =>
      tx
        .select()
        .from(calendarEventsTable)
        .where(and(eq(calendarEventsTable.userId, userId), eq(calendarEventsTable.id, id))),
    );
    if (!row) throw new EventNotFoundError();
    return {
      ...summary(row),
      description: row.description,
      attendees: row.attendees,
      organizerEmail: row.organizerEmail,
      timezone: row.timezone,
    };
  }

  /**
   * Reads [from, to) again from Google and brings our copy in line. Starts the first
   * import if it never finished. Quietly does nothing when Calendar isn't connected,
   * and at most once a minute per range unless `force`.
   */
  async sync(
    userId: string,
    input: RangeInput,
    now: Date = new Date(),
    force = false,
  ): Promise<CalendarSyncOutput> {
    const { from, to } = parseRange(input);
    const gateway = this.corsair();
    const account = await withUserTx(userId, (tx) => this.account(tx, userId));
    if (!gateway || !account || account.status !== "connected") {
      return { changed: 0, importStarted: false, sync: syncState(account) };
    }
    const key = `${userId}|${from.toISOString()}|${to.toISOString()}`;
    const last = this.reloadedAt.get(key);
    if (!force && last !== undefined && now.getTime() - last < SYNC_THROTTLE_MS) {
      return { changed: 0, importStarted: false, sync: syncState(account) };
    }
    this.remember(key, now.getTime());

    let importStarted = false;
    if (!account.backfilledAt) {
      await enqueueJob(
        "calendar-import",
        { userId },
        { singletonKey: `calendar-import:${userId}` },
      );
      importStarted = true;
    }
    const changed = await this.reload(userId, account, gateway, from, to);
    const updated = await withUserTx(userId, async (tx) => {
      const [row] = await tx
        .update(connectedAccountsTable)
        .set({ lastSyncedAt: now })
        .where(eq(connectedAccountsTable.id, account.id))
        .returning();
      return row ?? account;
    });
    return { changed, importStarted, sync: syncState(updated) };
  }

  /** First import (job `calendar-import`): 30 days back, 180 ahead. Safe to run again. */
  async importCalendar(userId: string, now: Date = new Date()): Promise<{ imported: number }> {
    const gateway = this.corsair();
    const account = await withUserTx(userId, (tx) => this.account(tx, userId));
    if (!gateway || !account || account.status !== "connected") return { imported: 0 };
    const from = new Date(now.getTime() - IMPORT_DAYS_BACK * DAY_MS);
    const to = new Date(now.getTime() + IMPORT_DAYS_AHEAD * DAY_MS);
    const imported = await this.reload(userId, account, gateway, from, to);
    await withUserTx(userId, (tx) =>
      tx
        .update(connectedAccountsTable)
        .set({ backfilledAt: now, lastSyncedAt: now })
        .where(eq(connectedAccountsTable.id, account.id)),
    );
    logger.info("Calendar import finished", { imported });
    return { imported };
  }

  /** Week or month, and the first day of the week (settings). */
  async preferences(userId: string): Promise<CalendarPreferences> {
    const [row] = await withUserTx(userId, (tx) =>
      tx
        .select({
          view: userSettingsTable.defaultCalendarView,
          weekStartsOn: userSettingsTable.weekStartsOn,
        })
        .from(userSettingsTable)
        .where(eq(userSettingsTable.userId, userId)),
    );
    return { view: row?.view ?? "week", weekStartsOn: row?.weekStartsOn ?? 1 };
  }

  /** Remembers week or month for next time, on every device (T4.4). */
  async setView(userId: string, view: CalendarView): Promise<{ view: CalendarView }> {
    await withUserTx(userId, (tx) =>
      tx
        .update(userSettingsTable)
        .set({ defaultCalendarView: view })
        .where(eq(userSettingsTable.userId, userId)),
    );
    return { view };
  }

  /** Removes OneDesk's copies of someone's calendar (Calendar disconnected, D82). */
  async forget(tx: Tx, userId: string): Promise<void> {
    await tx.delete(calendarEventsTable).where(eq(calendarEventsTable.userId, userId));
  }

  // ── writing (T4.2, T4.5, T4.7) ──────────────────────────────────────────

  /**
   * Creates an event on the primary calendar. Guests get Google's invitation and a
   * Meet link is added when asked: Corsair's create can't do either, so the event is
   * created first and then updated with them (and removed again if that fails).
   */
  async createEvent(
    userId: string,
    input: EventFieldsInput,
  ): Promise<{ event: EventSummary; invited: number }> {
    const fields = parseFields(input);
    const { account, gateway } = await this.requireCalendar(userId);
    const created = await this.call(userId, () =>
      gateway.calendar.createEvent(userId, toGoogle(fields)),
    );
    return this.finishCreate(userId, account, gateway, created, fields, { source: "user" });
  }

  /**
   * The Google event the assistant asks Corsair to create for these fields (held for
   * approval, D94). Guests and Meet are added after approval, as for any new event.
   */
  googleEventFor(input: EventFieldsInput): { fields: EventFields; event: CalendarApiEvent } {
    const fields = parseFields(input);
    return { fields, event: toGoogle(fields) };
  }

  /**
   * After the assistant's event was approved and Corsair created it: invites the guests,
   * adds Meet, saves it and records it as the assistant's.
   */
  async createApprovedEvent(
    userId: string,
    created: CalendarApiEvent,
    input: EventFieldsInput,
    agentSessionId: string,
  ): Promise<{ event: EventSummary; invited: number }> {
    const fields = parseFields(input);
    const { account, gateway } = await this.requireCalendar(userId);
    return this.finishCreate(userId, account, gateway, created, fields, {
      source: "ai",
      agentSessionId,
    });
  }

  private async finishCreate(
    userId: string,
    account: Account,
    gateway: CorsairGateway,
    created: CalendarApiEvent,
    fields: EventFields,
    by: { source: "user" } | { source: "ai"; agentSessionId: string },
  ): Promise<{ event: EventSummary; invited: number }> {
    if (!created.id) throw new UpstreamError("Google Calendar");
    let final = created;
    const invited = fields.guests.length;
    if (invited > 0 || fields.meet) {
      try {
        final = await this.call(userId, () =>
          gateway.calendar.updateEvent(
            userId,
            created.id!,
            {
              ...created,
              attendees: fields.guests.map((email) => ({ email })),
              ...(fields.meet ? { conferenceData: meetRequest() } : {}),
            },
            { sendUpdates: invited > 0 ? "all" : "none", ...(fields.meet ? meetVersion : {}) },
          ),
        );
      } catch (error) {
        // Don't leave half an event behind (no guests told: none were invited yet).
        await gateway.calendar
          .deleteEvent(userId, created.id, { sendUpdates: "none" })
          .catch(() => undefined);
        throw error;
      }
    }
    const parsed = parseEvent(final);
    if (!parsed) throw new UpstreamError("Google Calendar");
    return withUserTx(userId, async (tx) => {
      const row = await this.save(tx, userId, account.id, parsed);
      await this.history.log(tx, userId, {
        action: "event_created",
        source: by.source,
        summary: `Created ${quoted(row.title)}${invited ? ` and invited ${people(invited)}` : ""}${by.source === "ai" ? " (approved in the assistant)" : ""}`,
        entityType: "calendar_event",
        entityId: row.id,
        metadata: { guests: invited, meet: fields.meet },
        undoable: true,
        undoPayload: { eventId: row.id, inverse: "deleteEvent" },
        ...(by.source === "ai" ? { agentSessionId: by.agentSessionId } : {}),
      });
      return { event: summary(row), invited };
    });
  }

  /**
   * Changes an event you organise. Reads the whole event from Google first and changes
   * only what the form covers, so reminders, colour, rooms and guests' answers survive
   * the full update. Guests are emailed about the change. A recurring event's
   * occurrence changes on its own.
   */
  async updateEvent(
    userId: string,
    id: string,
    input: EventFieldsInput,
  ): Promise<{ event: EventSummary; before: EventFields; notified: number }> {
    const fields = parseFields(input);
    const { account, gateway } = await this.requireCalendar(userId);
    const row = await this.row(userId, id);
    if (!row.isOrganizer) {
      throw new ForbiddenError("not the organiser", "Only the organiser can change this event.");
    }
    const before = fieldsOf(row, fields.timeZone);
    const current = await this.call(userId, () =>
      gateway.calendar.getEvent(userId, row.externalId),
    );
    const hadMeet = Boolean(current.hangoutLink || current.conferenceData);
    const next: CalendarApiEvent = {
      ...current,
      ...toGoogle(fields),
      // An unchanged description keeps Google's formatting (we only hold plain text).
      ...(fields.description === (row.description ?? "")
        ? { description: current.description }
        : {}),
      attendees: mergeGuests(current, fields.guests),
    };
    if (next.description === undefined) delete next.description;
    let conference = {};
    if (fields.meet && !hadMeet) {
      next.conferenceData = meetRequest();
      conference = meetVersion;
    } else if (!fields.meet && hadMeet) {
      delete next.conferenceData;
      delete next.hangoutLink;
      conference = meetVersion;
    }
    const notified = new Set([...guestEmails(current), ...fields.guests]).size;
    const sendUpdates: SendUpdates = notified > 0 ? "all" : "none";
    const updated = await this.call(userId, () =>
      gateway.calendar.updateEvent(userId, row.externalId, next, { sendUpdates, ...conference }),
    );
    const parsed = parseEvent(updated);
    if (!parsed) throw new UpstreamError("Google Calendar");
    return withUserTx(userId, async (tx) => {
      const saved = await this.save(tx, userId, account.id, parsed);
      await this.history.log(tx, userId, {
        action: "event_updated",
        source: "user",
        summary: `Changed ${quoted(saved.title)}`,
        entityType: "calendar_event",
        entityId: saved.id,
        metadata: { guests: fields.guests.length, notified },
        undoable: true,
        undoPayload: { eventId: saved.id },
      });
      return { event: summary(saved), before, notified };
    });
  }

  /**
   * Deletes an event. If you organise it, guests are told it's cancelled; if you're a
   * guest, it just leaves your calendar. Already gone from Google counts as done.
   */
  async deleteEvent(
    userId: string,
    id: string,
    timeZone = "UTC",
  ): Promise<{ deleted: EventFields; notified: number }> {
    const { gateway } = await this.requireCalendar(userId);
    const row = await this.row(userId, id);
    const deleted = fieldsOf(row, timeZone);
    const notified = row.isOrganizer ? deleted.guests.length : 0;
    await this.call(userId, () =>
      gateway.calendar
        .deleteEvent(userId, row.externalId, { sendUpdates: notified > 0 ? "all" : "none" })
        .catch((error: unknown) => {
          // Already deleted in Google (404 / 410): nothing left to do there.
          const status = httpStatus(error);
          if (status !== 404 && status !== 410) throw error;
        }),
    );
    await withUserTx(userId, async (tx) => {
      await tx
        .delete(calendarEventsTable)
        .where(and(eq(calendarEventsTable.userId, userId), eq(calendarEventsTable.id, id)));
      await this.history.log(tx, userId, {
        action: "event_deleted",
        source: "user",
        summary: `Deleted ${quoted(row.title)}`,
        entityType: "calendar_event",
        entityId: id,
        metadata: { guests: deleted.guests.length, notified },
        undoable: true,
        undoPayload: { recreate: true },
      });
    });
    return { deleted, notified };
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private async requireCalendar(
    userId: string,
  ): Promise<{ account: Account; gateway: CorsairGateway }> {
    const gateway = this.corsair();
    const account = await withUserTx(userId, (tx) => this.account(tx, userId));
    if (
      !gateway ||
      !account ||
      (account.status !== "connected" && account.status !== "needs_reconnect")
    ) {
      throw new IntegrationNotConnectedError("Google Calendar");
    }
    return { account, gateway };
  }

  private async row(userId: string, id: string): Promise<EventRow> {
    const [row] = await withUserTx(userId, (tx) =>
      tx
        .select()
        .from(calendarEventsTable)
        .where(and(eq(calendarEventsTable.userId, userId), eq(calendarEventsTable.id, id))),
    );
    if (!row) throw new EventNotFoundError();
    return row;
  }

  /** Inserts or updates one event (by Google id) and returns our row. */
  private async save(
    tx: Tx,
    userId: string,
    accountId: string,
    event: ParsedEvent,
  ): Promise<EventRow> {
    const [row] = await tx
      .insert(calendarEventsTable)
      .values({ ...event, userId, connectedAccountId: accountId })
      .onConflictDoUpdate({
        target: [calendarEventsTable.userId, calendarEventsTable.externalId],
        set: { ...event, connectedAccountId: accountId },
      })
      .returning();
    if (!row) throw new Error("event upsert returned no row");
    return row;
  }

  private async account(tx: Tx, userId: string): Promise<Account | undefined> {
    const [account] = await tx
      .select()
      .from(connectedAccountsTable)
      .where(
        and(
          eq(connectedAccountsTable.userId, userId),
          eq(connectedAccountsTable.provider, "google_calendar"),
        ),
      );
    return account;
  }

  /**
   * Reads every event overlapping [from, to) from Google (a day wider each side, so
   * all-day events in any zone are included), saves new and changed ones, and removes
   * ours that Google no longer has in that range. Returns how many changed.
   */
  private async reload(
    userId: string,
    account: Account,
    gateway: CorsairGateway,
    from: Date,
    to: Date,
  ): Promise<number> {
    const timeMin = new Date(from.getTime() - DAY_MS).toISOString();
    const timeMax = new Date(to.getTime() + DAY_MS).toISOString();
    const parsed = new Map<string, ParsedEvent>();
    let complete = false;
    await this.call(userId, async () => {
      let pageToken: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const res = await gateway.calendar.listEvents(userId, {
          timeMin,
          timeMax,
          ...(pageToken ? { pageToken } : {}),
        });
        for (const item of res.items) {
          const event = parseEvent(item);
          if (event) parsed.set(event.externalId, event);
        }
        if (!res.nextPageToken) {
          complete = true;
          return;
        }
        pageToken = res.nextPageToken;
      }
    });

    return withUserTx(userId, async (tx) => {
      const ids = [...parsed.keys()];
      const known = ids.length
        ? await tx
            .select({ externalId: calendarEventsTable.externalId, etag: calendarEventsTable.etag })
            .from(calendarEventsTable)
            .where(
              and(
                eq(calendarEventsTable.userId, userId),
                inArray(calendarEventsTable.externalId, ids),
              ),
            )
        : [];
      const etags = new Map(known.map((k) => [k.externalId, k.etag]));
      const changed = [...parsed.values()].filter(
        (e) => !etags.has(e.externalId) || e.etag === null || etags.get(e.externalId) !== e.etag,
      );
      for (const event of changed) await this.save(tx, userId, account.id, event);
      let removed = 0;
      if (complete) {
        const gone = await tx
          .delete(calendarEventsTable)
          .where(
            and(
              eq(calendarEventsTable.userId, userId),
              lt(calendarEventsTable.startAt, to),
              gt(calendarEventsTable.endAt, from),
              ids.length ? notInArray(calendarEventsTable.externalId, ids) : sql`true`,
            ),
          )
          .returning({ id: calendarEventsTable.id });
        removed = gone.length;
      }
      return changed.length + removed;
    });
  }

  /** Runs Calendar calls, turning Corsair's errors into ours. */
  private async call<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof AppError) throw error;
      const mapped = await this.integrations.translateCorsairError(
        userId,
        "google_calendar",
        error,
      );
      if (mapped !== error) throw mapped;
      logger.error("Calendar call failed", { error: errorName(error) });
      throw new UpstreamError("Google Calendar", { cause: error });
    }
  }

  private remember(key: string, at: number): void {
    if (this.reloadedAt.size > 5_000) {
      for (const [k, t] of this.reloadedAt) {
        if (at - t >= SYNC_THROTTLE_MS) this.reloadedAt.delete(k);
      }
    }
    this.reloadedAt.set(key, at);
  }
}

/** Google's `conferenceDataVersion` that applies conferenceData (add or remove Meet). */
const meetVersion = { conferenceDataVersion: 1 } as const;

function meetRequest(): NonNullable<CalendarApiEvent["conferenceData"]> {
  return {
    createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } },
  };
}

function parseFields(input: EventFieldsInput): EventFields {
  const parsed = eventFieldsSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      "bad event fields",
      parsed.error.issues[0]?.message ?? "Check the event's details.",
    );
  }
  // One invitation per address, whatever the case.
  const seen = new Set<string>();
  const guests = parsed.data.guests.filter((g) => {
    const key = g.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { ...parsed.data, guests };
}

/** The fields OneDesk sets on Google's event. */
function toGoogle(f: EventFields): CalendarApiEvent {
  const timed = (iso: string) => ({ dateTime: new Date(iso).toISOString(), timeZone: f.timeZone });
  const end = f.allDay ? addDay(f.endDate!) : undefined;
  return {
    summary: f.title,
    location: f.location,
    description: f.description,
    start: f.allDay ? { date: f.startDate! } : timed(f.startAt!),
    end: f.allDay ? { date: end! } : timed(f.endAt!),
  };
}

function addDay(key: string): string {
  return new Date(Date.parse(`${key}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
}

function guestEmails(event: CalendarApiEvent): string[] {
  return (event.attendees ?? [])
    .filter((a) => a.email && !a.self && !a.resource && !a.organizer)
    .map((a) => a.email!);
}

/**
 * The guest list after an edit: people kept keep their answers; rooms, the organiser
 * and you stay; people removed go; new people are added.
 */
function mergeGuests(current: CalendarApiEvent, guests: string[]) {
  const wanted = new Set(guests.map((g) => g.toLowerCase()));
  const kept = (current.attendees ?? []).filter(
    (a) => a.self || a.resource || a.organizer || (a.email && wanted.has(a.email.toLowerCase())),
  );
  const have = new Set(kept.map((a) => a.email?.toLowerCase()));
  return [...kept, ...guests.filter((g) => !have.has(g.toLowerCase())).map((email) => ({ email }))];
}

/** The form's fields for an event as we hold it (for Undo and the editor). */
function fieldsOf(row: EventRow, timeZone: string): EventFields {
  const guests = row.attendees.filter((a) => !a.self && !a.organizer).map((a) => a.email);
  const base = {
    title: row.title,
    timeZone: row.timezone ?? timeZone,
    location: row.location,
    description: row.description ?? "",
    guests,
    meet: row.meetUrl !== null,
  };
  if (row.allDay) {
    const startDate = row.startAt.toISOString().slice(0, 10);
    const last = new Date(Math.max(row.startAt.getTime(), row.endAt.getTime() - DAY_MS));
    return { ...base, allDay: true, startDate, endDate: last.toISOString().slice(0, 10) };
  }
  return {
    ...base,
    allDay: false,
    startAt: row.startAt.toISOString(),
    endAt: row.endAt.toISOString(),
  };
}

function quoted(title: string): string {
  const t = title.trim() || "(No title)";
  return `“${t.length > 200 ? `${t.slice(0, 199)}…` : t}”`;
}

function people(n: number): string {
  return n === 1 ? "1 person" : `${n} people`;
}

function parseRange(input: RangeInput): { from: Date; to: Date } {
  const parsed = rangeInputSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError("bad calendar range");
  return { from: new Date(parsed.data.from), to: new Date(parsed.data.to) };
}

/** Timed events overlapping [from, to); all-day events within the zone margin of it. */
function overlaps(from: Date, to: Date) {
  const t = calendarEventsTable;
  return or(
    and(eq(t.allDay, false), lt(t.startAt, to), gt(t.endAt, from)),
    and(
      eq(t.allDay, true),
      lt(t.startAt, new Date(to.getTime() + ZONE_MARGIN_MS)),
      gt(t.endAt, new Date(from.getTime() - ZONE_MARGIN_MS)),
    ),
  )!;
}

function summary(row: EventRow): EventSummary {
  return {
    id: row.id,
    title: row.title,
    startAt: row.startAt.toISOString(),
    endAt: row.endAt.toISOString(),
    allDay: row.allDay,
    location: row.location,
    meetUrl: row.meetUrl,
    htmlLink: row.htmlLink,
    status: row.status,
    myResponse: row.myResponse,
    isOrganizer: row.isOrganizer,
    attendeeCount: row.attendees.length,
    recurring: row.recurringEventId !== null,
  };
}

function syncState(account: Account | undefined): CalendarSyncState {
  const connected = account?.status === "connected" || account?.status === "needs_reconnect";
  return {
    connected,
    importing: connected && !account?.backfilledAt,
    lastSyncedAt: account?.lastSyncedAt?.toISOString() ?? null,
  };
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}
