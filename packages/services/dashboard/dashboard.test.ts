/**
 * Dashboard summary (T1.28b, PRD FR-D2–D4): greeting from the user's own time zone,
 * a quote that is stable for a user's day and changes the next day, and counts that
 * come only from the user's own rows.
 */
import { eq, systemDb } from "@repo/database";
import { historyLogTable, quotesTable, userSettingsTable, usersTable } from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { beforeEach, describe, expect, it } from "vitest";
import UserService from "../user";
import DashboardService, { quoteIndex, stableHash } from "./index";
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
  await systemDb
    .insert(quotesTable)
    .values(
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

  it("returns when the person was last here", async () => {
    const userId = await seedUser("user_seen", "Seen");
    expect((await dashboard.summary(userId)).lastSeenAt).toBeNull();
    const seen = new Date("2026-12-01T10:00:00Z");
    await systemDb.update(usersTable).set({ lastSeenAt: seen }).where(eq(usersTable.id, userId));
    expect((await dashboard.summary(userId)).lastSeenAt).toBe(seen.toISOString());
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
