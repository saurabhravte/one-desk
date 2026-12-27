/**
 * Dashboard summary (T1.28b, PRD FR-D2–D4): greeting from the user's own time zone,
 * a quote that is stable for a user's day and changes the next day, and counts that
 * come only from the user's own rows.
 */
import { eq, systemDb } from "@repo/database";
import {
  connectedAccountsTable,
  historyLogTable,
  quotesTable,
  userSettingsTable,
  usersTable,
} from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { beforeEach, describe, expect, it } from "vitest";
import UserService from "../user";
import DashboardService, { activityRange, quoteIndex, stableHash } from "./index";
import { dashboardSummarySchema } from "./model";

const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services").admin;
const users = new UserService();
const dashboard = new DashboardService();

async function seedUser(clerkId: string, firstName: string | null, timeZone = "UTC") {
  const { userId } = await users.upsertFromClerkProfile({
    clerkId,
    email: `${clerkId}@example.test`,
    firstName,
    lastName: null,
    imageUrl: null,
  });
  await systemDb
    .update(userSettingsTable)
    .set({ timezone: timeZone })
    .where(eq(userSettingsTable.userId, userId));
  return userId;
}

async function seedQuotes(n: number) {
  await systemDb.insert(quotesTable).values(
    Array.from({ length: n }, (_, i) => ({
      text: `Quote number ${i} for the tests.`,
      author: `Author ${i}`,
    })),
  );
}

beforeEach(async () => {
  await truncateAppTables(adminUrl);
  await systemDb.delete(quotesTable);
});

describe("DashboardService.summary", () => {
  it("greets by the user's own time zone and first name", async () => {
    const userId = await seedUser("user_priya", "Priya", "Asia/Kolkata");
    // 03:00 UTC = 08:30 in Kolkata (morning) but night in UTC.
    const summary = await dashboard.summary(userId, new Date("2026-12-08T03:00:00Z"));
    expect(summary.greeting).toEqual({ period: "morning", firstName: "Priya" });
    expect(summary.timeZone).toBe("Asia/Kolkata");
    expect(summary.localDate).toBe("2026-12-08");
    expect(() => dashboardSummarySchema.parse(summary)).not.toThrow();
  });

  it.each([
    ["2026-12-08T05:00:00Z", "morning"],
    ["2026-12-08T11:59:00Z", "morning"],
    ["2026-12-08T12:00:00Z", "afternoon"],
    ["2026-12-08T17:00:00Z", "evening"],
    ["2026-12-08T22:00:00Z", "night"],
    ["2026-12-08T04:59:00Z", "night"],
  ])("at %s UTC it is %s", async (iso, period) => {
    const userId = await seedUser("user_utc", null);
    const summary = await dashboard.summary(userId, new Date(iso));
    expect(summary.greeting.period).toBe(period);
    expect(summary.greeting.firstName).toBeNull();
  });

  it("uses the local date, not the UTC date", async () => {
    const userId = await seedUser("user_ny", "Sam", "America/New_York");
    // 02:00 UTC on the 9th is still the evening of the 8th in New York.
    const summary = await dashboard.summary(userId, new Date("2026-12-09T02:00:00Z"));
    expect(summary.localDate).toBe("2026-12-08");
    expect(summary.greeting.period).toBe("evening");
  });

  it("keeps one quote all day and changes it on other days", async () => {
    await seedQuotes(18);
    const userId = await seedUser("user_q", "Q", "Asia/Kolkata");
    const morning = await dashboard.summary(userId, new Date("2026-12-08T01:00:00Z"));
    const evening = await dashboard.summary(userId, new Date("2026-12-08T15:00:00Z"));
    expect(morning.quote).toEqual(evening.quote);
    expect(morning.quote?.text).toMatch(/^Quote number \d+/);

    const days = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        dashboard.summary(userId, new Date(Date.UTC(2026, 11, 10 + i, 6))),
      ),
    );
    expect(new Set(days.map((d) => d.quote?.text)).size).toBeGreaterThan(1);
  });

  it("skips inactive quotes and returns null when there are none", async () => {
    const userId = await seedUser("user_none", "N");
    await systemDb
      .insert(quotesTable)
      .values({ text: "Only an inactive quote here.", author: "A", isActive: false });
    expect((await dashboard.summary(userId)).quote).toBeNull();
  });

  it("counts only this user's AI actions from the last 7 days", async () => {
    const me = await seedUser("user_me", "Me");
    const other = await seedUser("user_other", "Other");
    const now = new Date();
    const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 3_600_000);
    await systemDb.insert(historyLogTable).values([
      { userId: me, action: "email_sent", source: "ai", summary: "Sent", createdAt: daysAgo(1) },
      {
        userId: me,
        action: "email_archived",
        source: "ai",
        summary: "Archived",
        createdAt: daysAgo(6),
      },
      { userId: me, action: "email_sent", source: "ai", summary: "Old", createdAt: daysAgo(8) },
      {
        userId: me,
        action: "email_sent",
        source: "user",
        summary: "By hand",
        createdAt: daysAgo(1),
      },
      {
        userId: other,
        action: "email_sent",
        source: "ai",
        summary: "Not mine",
        createdAt: daysAgo(1),
      },
    ]);
    expect((await dashboard.summary(me, now)).stats.aiActionsThisWeek).toBe(2);
  });

  it("reports Gmail and Calendar as not connected, with nothing to count yet", async () => {
    const userId = await seedUser("user_new", "New");
    const summary = await dashboard.summary(userId);
    expect(summary.gmail.connected).toBe(false);
    expect(summary.calendar.connected).toBe(false);
    expect(summary.stats).toMatchObject({
      unread: null,
      urgent: null,
      meetingsToday: null,
      missedSinceAway: 0,
    });
    expect(summary.incoming).toEqual([]);
    expect(summary.upcoming).toEqual([]);
  });

  it("remembers that the setup checklist was hidden (T2.8)", async () => {
    const userId = await seedUser("user_me", "Me");
    expect((await dashboard.summary(userId)).onboarding).toEqual({ checklistDismissed: false });
    await users.dismissChecklist(userId);
    await users.dismissChecklist(userId); // idempotent
    expect((await dashboard.summary(userId)).onboarding).toEqual({ checklistDismissed: true });
  });

  it("reports an app as connected only while its connection works (T2.3)", async () => {
    const me = await seedUser("user_me", "Me");
    const other = await seedUser("user_other", "Other");
    await systemDb.insert(connectedAccountsTable).values([
      { userId: me, provider: "gmail", status: "connected" },
      { userId: me, provider: "google_calendar", status: "needs_reconnect" },
      { userId: other, provider: "google_calendar", status: "connected" },
    ]);
    const summary = await dashboard.summary(me);
    expect(summary.gmail.connected).toBe(true);
    expect(summary.calendar.connected).toBe(false);
  });

  it("returns when the person was last here", async () => {
    const userId = await seedUser("user_seen", "Seen");
    expect((await dashboard.summary(userId)).lastSeenAt).toBeNull();
    const seen = new Date("2026-12-01T10:00:00Z");
    await systemDb.update(usersTable).set({ lastSeenAt: seen }).where(eq(usersTable.id, userId));
    expect((await dashboard.summary(userId)).lastSeenAt).toBe(seen.toISOString());
  });
});

describe("activity", () => {
  it("covers this week, this month and the last 14 days", () => {
    // Tue 8 Dec 2026, weeks start Monday: Mon 7 – Sun 13; month 1–31; 14 days from 25 Nov.
    expect(activityRange("2026-12-08", 1)).toEqual({ start: "2026-11-25", end: "2026-12-31" });
    // Thu 31 Dec, weeks start Sunday: week 27 Dec – 2 Jan runs into next month.
    expect(activityRange("2026-12-31", 0)).toEqual({ start: "2026-12-01", end: "2027-01-02" });
  });

  it("counts your and the assistant's actions per local day, every day present", async () => {
    const userId = await seedUser("user_act", "Act", "Asia/Kolkata");
    const now = new Date("2026-12-08T10:00:00Z"); // 15:30 in Kolkata, Tue 8 Dec
    await systemDb.insert(historyLogTable).values([
      // 7 Dec 20:00 UTC = 8 Dec 01:30 in Kolkata: counts for the 8th, not the 7th.
      {
        userId,
        action: "email_sent",
        source: "user",
        summary: "a",
        createdAt: new Date("2026-12-07T20:00:00Z"),
      },
      {
        userId,
        action: "email_sent",
        source: "ai",
        summary: "b",
        createdAt: new Date("2026-12-08T09:00:00Z"),
      },
      {
        userId,
        action: "email_sent",
        source: "ai",
        summary: "c",
        createdAt: new Date("2026-12-08T09:30:00Z"),
      },
      {
        userId,
        action: "email_sent",
        source: "system",
        summary: "d",
        createdAt: new Date("2026-12-08T09:30:00Z"),
      },
      {
        userId,
        action: "email_sent",
        source: "user",
        summary: "e",
        createdAt: new Date("2026-12-01T06:00:00Z"),
      },
    ]);
    const { activity } = await dashboard.summary(userId, now);
    expect(activity.weekStartsOn).toBe(1);
    expect(activity.days[0]?.date).toBe("2026-11-25");
    expect(activity.days.at(-1)?.date).toBe("2026-12-31");
    expect(activity.days).toHaveLength(37);
    const day = (date: string) => activity.days.find((d) => d.date === date);
    expect(day("2026-12-08")).toEqual({ date: "2026-12-08", you: 1, assistant: 2 });
    expect(day("2026-12-07")).toEqual({ date: "2026-12-07", you: 0, assistant: 0 });
    expect(day("2026-12-01")).toEqual({ date: "2026-12-01", you: 1, assistant: 0 });
    expect(day("2026-12-20")).toEqual({ date: "2026-12-20", you: 0, assistant: 0 });
  });
});

describe("quote pick", () => {
  it("is stable and spreads users across quotes", () => {
    expect(stableHash("a")).toBe(stableHash("a"));
    expect(quoteIndex("u1", "2026-12-08", 0)).toBe(-1);
    const picks = new Set(
      Array.from({ length: 50 }, (_, i) => quoteIndex(`user-${i}`, "2026-12-08", 18)),
    );
    expect(picks.size).toBeGreaterThan(8);
    for (const p of picks) expect(p).toBeGreaterThanOrEqual(0);
  });
});
