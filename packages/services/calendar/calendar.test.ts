/**
 * CalendarService (T4.1, T4.2 reading, T2.6 Calendar import) against the test database
 * and an in-memory Google Calendar: the import window, ranges, reloading a range
 * (new, changed and removed events), the dashboard's meetings, preferences, errors,
 * and that nothing crosses from one person to another.
 */
import { and, eq, systemDb } from "@repo/database";
import { calendarEventsTable, connectedAccountsTable } from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { beforeEach, describe, expect, it } from "vitest";
import type { CorsairGateway } from "../clients/corsair";
import DashboardService from "../dashboard";
import { createFakeCalendar, createFakeMailbox, timedEvent } from "../fake-corsair";
import HistoryService from "../history";
import IntegrationsService from "../integrations";
import UserService from "../user";
import { RecordingQueue, setJobQueue } from "../utils/jobs";
import CalendarService, { IMPORT_DAYS_AHEAD, IMPORT_DAYS_BACK } from "./index";
import { eventDetailSchema, rangeOutputSchema } from "./model";

const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services").admin;
const users = new UserService();
const NOW = new Date("2026-12-24T06:00:00Z");
const DAY = 86_400_000;
const at = (iso: string) => new Date(iso).toISOString();
/** The week of Mon 21 – Sun 27 Dec 2026 in UTC. */
const WEEK = { from: at("2026-12-21T00:00:00Z"), to: at("2026-12-28T00:00:00Z") };

let calendar: ReturnType<typeof createFakeCalendar>;
let queue: RecordingQueue;
let service: CalendarService;
let integrations: IntegrationsService;
let status: "connected" | "missing_credentials";

function gateway(): CorsairGateway {
  return {
    gmail: createFakeMailbox().gateway,
    calendar: calendar.gateway,
    connectionStatus: async () => ({ googlecalendar: status }),
    createConnectLink: async () => ({ connectUrl: "https://hub.test/x", expiresAt: null }),
    disconnect: async () => ({ disconnected: true }),
    accountEmail: async () => null,
    deliveryHandler: () => (() => undefined) as never,
  };
}

async function seedUser(clerkId = "user_priya") {
  const { userId } = await users.upsertFromClerkProfile({
    clerkId,
    email: `${clerkId}@example.test`,
    firstName: "Priya",
    lastName: null,
    imageUrl: null,
  });
  return userId;
}

async function connectCalendar(userId: string, imported = true) {
  await systemDb.insert(connectedAccountsTable).values({
    userId,
    provider: "google_calendar",
    status: "connected",
    connectedAt: new Date(NOW.getTime() - DAY),
    ...(imported ? { backfilledAt: new Date(NOW.getTime() - DAY) } : {}),
  });
}

async function saved(userId: string) {
  const rows = await systemDb
    .select()
    .from(calendarEventsTable)
    .where(eq(calendarEventsTable.userId, userId))
    .orderBy(calendarEventsTable.startAt);
  return rows.map((r) => r.externalId);
}

beforeEach(async () => {
  await truncateAppTables(adminUrl);
  calendar = createFakeCalendar();
  queue = new RecordingQueue();
  setJobQueue(queue);
  status = "connected";
  integrations = new IntegrationsService(new HistoryService(), gateway);
  service = new CalendarService(integrations, gateway);
});

describe("first import (T2.6)", () => {
  it(`brings in ${IMPORT_DAYS_BACK} days back and ${IMPORT_DAYS_AHEAD} ahead, once`, async () => {
    const userId = await seedUser();
    await connectCalendar(userId, false);
    calendar.add(
      timedEvent("past", at("2026-12-01T09:00:00Z"), 30),
      timedEvent("soon", at("2026-12-28T09:00:00Z"), 30),
      timedEvent("too-old", at("2026-10-01T09:00:00Z"), 30),
      timedEvent("too-far", at("2027-09-01T09:00:00Z"), 30),
      {
        id: "xmas",
        summary: "Christmas",
        start: { date: "2026-12-25" },
        end: { date: "2026-12-26" },
        etag: '"1"',
      },
    );
    expect(await service.importCalendar(userId, NOW)).toEqual({ imported: 3 });
    expect(await saved(userId)).toEqual(["past", "xmas", "soon"]);
    const [account] = await systemDb.select().from(connectedAccountsTable);
    expect(account?.backfilledAt?.toISOString()).toBe(NOW.toISOString());

    // Again: nothing changed, nothing written.
    expect(await service.importCalendar(userId, NOW)).toEqual({ imported: 0 });
  });

  it("does nothing until Calendar is connected", async () => {
    const userId = await seedUser();
    calendar.add(timedEvent("e", at("2026-12-24T09:00:00Z"), 30));
    expect(await service.importCalendar(userId, NOW)).toEqual({ imported: 0 });
    expect(calendar.gateway.listEvents).not.toHaveBeenCalled();
  });
});

describe("a range", () => {
  it("lists what overlaps it, earliest first, with all-day events for any zone", async () => {
    const userId = await seedUser();
    await connectCalendar(userId);
    calendar.add(
      timedEvent("before", at("2026-12-20T22:00:00Z"), 60),
      timedEvent("spans-start", at("2026-12-20T23:30:00Z"), 60),
      timedEvent("wed", at("2026-12-23T10:00:00Z"), 30, {
        hangoutLink: "https://meet.google.com/abc-defg-hij",
        attendees: [{ email: "me@gmail.test", self: true, responseStatus: "declined" }],
        organizer: { email: "asha@example.com" },
        recurringEventId: "series1",
      }),
      {
        id: "xmas",
        summary: "Christmas",
        start: { date: "2026-12-25" },
        end: { date: "2026-12-26" },
      },
      timedEvent("next-week", at("2026-12-28T00:00:00Z"), 30),
    );
    await service.importCalendar(userId, NOW);

    const out = rangeOutputSchema.parse(await service.range(userId, WEEK));
    expect(out.events.map((e) => e.title)).toEqual(["Event spans-start", "Event wed", "Christmas"]);
    expect(out.events[1]).toMatchObject({
      meetUrl: "https://meet.google.com/abc-defg-hij",
      myResponse: "declined",
      isOrganizer: false,
      attendeeCount: 1,
      recurring: true,
      allDay: false,
    });
    expect(out.events[2]).toMatchObject({ allDay: true, startAt: at("2026-12-25T00:00:00Z") });
    expect(out.sync).toMatchObject({ connected: true, importing: false });

    // An all-day event on Monday shows in a week whose boundaries are in India (UTC+5:30).
    calendar.add({
      id: "mon",
      summary: "Leave",
      start: { date: "2026-12-21" },
      end: { date: "2026-12-22" },
    });
    await service.sync(userId, WEEK, NOW, true);
    const india = await service.range(userId, {
      from: "2026-12-21T00:00:00+05:30",
      to: "2026-12-28T00:00:00+05:30",
    });
    expect(india.events.map((e) => e.title)).toContain("Leave");
  });

  it("refuses a range that ends first or covers more than six weeks", async () => {
    const userId = await seedUser();
    await expect(service.range(userId, { from: WEEK.to, to: WEEK.from })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(
      service.range(userId, { from: WEEK.from, to: at("2027-03-01T00:00:00Z") }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("says when Calendar isn't connected or is still importing", async () => {
    const userId = await seedUser();
    expect((await service.range(userId, WEEK)).sync).toEqual({
      connected: false,
      importing: false,
      lastSyncedAt: null,
    });
    await connectCalendar(userId, false);
    expect((await service.range(userId, WEEK)).sync.importing).toBe(true);
  });
});

describe("reloading a range", () => {
  it("adds new events, updates changed ones and removes deleted ones, only in that range", async () => {
    const userId = await seedUser();
    await connectCalendar(userId);
    calendar.add(
      timedEvent("keep", at("2026-12-22T09:00:00Z"), 30, { etag: '"1"' }),
      timedEvent("change", at("2026-12-23T09:00:00Z"), 30, { etag: '"1"' }),
      timedEvent("delete", at("2026-12-24T09:00:00Z"), 30, { etag: '"1"' }),
      timedEvent("other-week", at("2027-01-05T09:00:00Z"), 30, { etag: '"1"' }),
    );
    await service.importCalendar(userId, NOW);

    calendar.add(
      timedEvent("change", at("2026-12-23T11:00:00Z"), 60, { summary: "Moved", etag: '"2"' }),
      timedEvent("new", at("2026-12-26T09:00:00Z"), 30, { etag: '"1"' }),
    );
    calendar.remove("delete");
    calendar.remove("other-week"); // outside the range: stays until its range is reloaded

    const out = await service.sync(userId, WEEK, NOW);
    expect(out).toMatchObject({ changed: 3, importStarted: false });
    expect(out.sync.lastSyncedAt).toBe(NOW.toISOString());
    expect(await saved(userId)).toEqual(["keep", "change", "new", "other-week"]);
    const moved = (await service.range(userId, WEEK)).events.find((e) => e.title === "Moved");
    expect(moved).toMatchObject({ startAt: at("2026-12-23T11:00:00Z") });
  });

  it("reloads a range at most once a minute unless asked", async () => {
    const userId = await seedUser();
    await connectCalendar(userId);
    await service.sync(userId, WEEK, NOW);
    await service.sync(userId, WEEK, new Date(NOW.getTime() + 30_000));
    expect(calendar.gateway.listEvents).toHaveBeenCalledTimes(1);
    await service.sync(userId, WEEK, new Date(NOW.getTime() + 30_000), true);
    await service.sync(userId, WEEK, new Date(NOW.getTime() + 91_000));
    expect(calendar.gateway.listEvents).toHaveBeenCalledTimes(3);
  });

  it("reads every page, and removes nothing when there were too many to read", async () => {
    const userId = await seedUser();
    await connectCalendar(userId);
    calendar = createFakeCalendar({ pageSize: 2 });
    service = new CalendarService(integrations, gateway);
    for (let i = 0; i < 5; i++) {
      calendar.add(timedEvent(`e${i}`, at(`2026-12-2${i + 1}T09:00:00Z`), 30));
    }
    expect((await service.sync(userId, WEEK, NOW)).changed).toBe(5);
    expect(calendar.gateway.listEvents).toHaveBeenCalledTimes(3);

    // 25 events at one a page is more than the 10 pages read: nothing is pruned.
    calendar = createFakeCalendar({ pageSize: 1 });
    service = new CalendarService(integrations, gateway);
    for (let i = 0; i < 25; i++) {
      calendar.add(timedEvent(`n${i}`, at("2026-12-26T09:00:00Z"), 30 + i));
    }
    await service.sync(userId, WEEK, NOW);
    expect(await saved(userId)).toHaveLength(15);
  });

  it("starts the import if it never finished, and does nothing when not connected", async () => {
    const me = await seedUser();
    await connectCalendar(me, false);
    expect((await service.sync(me, WEEK, NOW)).importStarted).toBe(true);
    expect(queue.jobs).toEqual([
      {
        name: "calendar-import",
        data: { userId: me },
        options: { singletonKey: `calendar-import:${me}` },
      },
    ]);

    const other = await seedUser("user_other");
    expect(await service.sync(other, WEEK, NOW)).toMatchObject({
      changed: 0,
      importStarted: false,
      sync: { connected: false },
    });
  });

  it("asks to reconnect when Google stopped accepting the grant, and explains other failures", async () => {
    const userId = await seedUser();
    await connectCalendar(userId);
    const { ReconnectRequiredError } = await import("corsair");
    calendar.gateway.listEvents.mockRejectedValueOnce(
      new ReconnectRequiredError({ connectUrl: null, plugin: "googlecalendar", tenantId: userId }),
    );
    await expect(service.sync(userId, WEEK, NOW)).rejects.toMatchObject({
      userMessage: "Reconnect Google Calendar to keep going.",
    });
    const [account] = await systemDb.select().from(connectedAccountsTable);
    expect(account?.status).toBe("needs_reconnect");

    await systemDb.update(connectedAccountsTable).set({ status: "connected" });
    calendar.gateway.listEvents.mockRejectedValueOnce(new Error("boom"));
    await expect(service.sync(userId, WEEK, NOW, true)).rejects.toMatchObject({
      code: "BAD_GATEWAY",
    });
  });
});

describe("one event", () => {
  it("shows its guests and description", async () => {
    const userId = await seedUser();
    await connectCalendar(userId);
    calendar.add(
      timedEvent("e", at("2026-12-24T09:00:00Z"), 30, {
        description: "Bring the numbers",
        attendees: [{ email: "sam@example.com", displayName: "Sam", responseStatus: "accepted" }],
      }),
    );
    await service.importCalendar(userId, NOW);
    const [event] = (await service.range(userId, WEEK)).events;
    const detail = eventDetailSchema.parse(await service.event(userId, event!.id));
    expect(detail).toMatchObject({
      description: "Bring the numbers",
      attendees: [{ email: "sam@example.com", name: "Sam", response: "accepted" }],
    });
  });
});

describe("one person never sees another's calendar", () => {
  it("in ranges, single events, reloads or the dashboard", async () => {
    const me = await seedUser("user_me");
    const other = await seedUser("user_other");
    await connectCalendar(me);
    await connectCalendar(other);
    calendar = createFakeCalendar({ owner: other });
    service = new CalendarService(integrations, gateway);
    calendar.add(timedEvent("secret", at("2026-12-24T09:00:00Z"), 30, { summary: "Secret" }));
    await service.importCalendar(other, NOW);
    const [theirs] = (await service.range(other, WEEK)).events;
    expect(theirs?.title).toBe("Secret");

    // Reloading my range sees my (empty) calendar and leaves theirs alone.
    await service.sync(me, WEEK, NOW, true);
    expect((await service.range(me, WEEK)).events).toEqual([]);
    await expect(service.event(me, theirs!.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
      userMessage: "That event isn't in your calendar any more.",
    });
    const summary = await new DashboardService().summary(me, NOW);
    expect(summary.upcoming).toEqual([]);
    expect(await saved(other)).toEqual(["secret"]);
  });
});

describe("week or month (T4.4)", () => {
  it("starts on week, remembers the choice, and knows the first day of the week", async () => {
    const userId = await seedUser();
    expect(await service.preferences(userId)).toEqual({ view: "week", weekStartsOn: 1 });
    expect(await service.setView(userId, "month")).toEqual({ view: "month" });
    expect(await service.preferences(userId)).toEqual({ view: "month", weekStartsOn: 1 });
  });
});

describe("dashboard meetings", () => {
  it("counts today's meetings and lists upcoming and missed ones, skipping declined and all-day", async () => {
    const userId = await seedUser();
    await connectCalendar(userId);
    await users.syncTimeZone(userId, "Asia/Kolkata");
    // NOW is 11:30 in India on Thu 24 Dec.
    calendar.add(
      timedEvent("early", at("2026-12-24T03:00:00Z"), 30, { summary: "Early" }),
      timedEvent("next", at("2026-12-24T08:00:00Z"), 30, {
        summary: "Next",
        hangoutLink: "https://meet.google.com/abc-defg-hij",
      }),
      timedEvent("declined", at("2026-12-24T09:00:00Z"), 30, {
        attendees: [{ email: "me@gmail.test", self: true, responseStatus: "declined" }],
      }),
      timedEvent("tomorrow", at("2026-12-25T04:00:00Z"), 30, { summary: "Tomorrow" }),
      {
        id: "xmas",
        summary: "Christmas",
        start: { date: "2026-12-25" },
        end: { date: "2026-12-26" },
      },
    );
    await service.importCalendar(userId, NOW);
    await systemDb
      .update(connectedAccountsTable)
      .set({ status: "connected" })
      .where(and(eq(connectedAccountsTable.userId, userId)));
    const { usersTable } = await import("@repo/database/schema");
    await systemDb
      .update(usersTable)
      .set({ lastSeenAt: new Date("2026-12-24T02:00:00Z") })
      .where(eq(usersTable.id, userId));

    const summary = await new DashboardService().summary(userId, NOW);
    expect(summary.stats.meetingsToday).toBe(2);
    expect(summary.upcoming.map((m) => m.title)).toEqual(["Next", "Tomorrow"]);
    expect(summary.upcoming[0]?.meetUrl).toBe("https://meet.google.com/abc-defg-hij");
    expect(summary.missed.meetings.map((m) => m.title)).toEqual(["Early"]);
  });

  it("says 'not available' while the first import runs", async () => {
    const userId = await seedUser();
    await connectCalendar(userId, false);
    const summary = await new DashboardService().summary(userId, NOW);
    expect(summary.calendar.connected).toBe(true);
    expect(summary.stats.meetingsToday).toBe(null);
  });
});

describe("connecting and disconnecting", () => {
  it("queues the first import on connect, and removes OneDesk's copies on disconnect", async () => {
    const userId = await seedUser();
    status = "missing_credentials";
    await integrations.overview(userId);
    await integrations.createConnectLink(userId, "google_calendar");
    status = "connected";
    await integrations.finishConnect(userId);
    expect(queue.jobs.map((j) => j.name)).toContain("calendar-import");

    calendar.add(timedEvent("e", at("2026-12-24T09:00:00Z"), 30));
    await service.importCalendar(userId, NOW);
    expect(await saved(userId)).toEqual(["e"]);
    await integrations.disconnect(userId, "google_calendar");
    expect(await saved(userId)).toEqual([]);
  });
});