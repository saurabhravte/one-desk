/**
 * Dashboard (T1.28b + reference B layout, PRD FR-D1–D4, DESIGN §5): everything shown
 * comes from dashboard.summary; empty states point to Connect; presence pings and
 * the browser time zone are reported; an unreachable API shows a friendly page.
 */
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetTimeZoneSyncForTests } from "~/hooks/use-time-zone-sync";
import { api, fakeSummary, renderApp, resetApi } from "~/router/testing";
import { greetingText } from "./dashboard-header";

vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);
vi.mock("@clerk/nextjs", async () => (await import("~/router/test-api")).clerkMock);

beforeEach(() => {
  resetApi();
  resetTimeZoneSyncForTests();
});

afterEach(() => {
  vi.useRealTimers();
});

function addDays(date: string, n: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

describe("greeting", () => {
  it.each([
    [{ period: "morning", firstName: "Priya" }, "Good morning, Priya"],
    [{ period: "afternoon", firstName: "Priya" }, "Good afternoon, Priya"],
    [{ period: "evening", firstName: null }, "Good evening"],
    [{ period: "night", firstName: "Sam" }, "Working late, Sam?"],
    [{ period: "night", firstName: "  " }, "Working late?"],
  ] as const)("%o → %s", (greeting, text) => {
    expect(greetingText(greeting)).toBe(text);
  });

  it("shows the greeting, today's quote and how fresh the page is", async () => {
    await renderApp("/app");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Good morning, Priya" }),
    ).toBeTruthy();
    expect(screen.getByText("“Well begun is half done.”")).toBeTruthy();
    expect(screen.getByText("— Aristotle")).toBeTruthy();
    expect(screen.getByText(/Last updated just now/)).toBeTruthy();
  });

  it("leaves the quote out when there is none", async () => {
    api.summary.mockResolvedValue(fakeSummary({ quote: null }));
    await renderApp("/app");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText(/Well begun/)).toBeNull();
  });
});

describe("before Gmail and Calendar are connected", () => {
  it("shows dashes for counts it can't know, and real ones it can", async () => {
    await renderApp("/app");
    const stats = await screen.findByRole("region", { name: "At a glance" });
    expect(within(stats).getAllByText("Not available")).toHaveLength(3);
    expect(within(stats).getByText("3")).toBeTruthy();
  });

  it("points every empty card to Connect", async () => {
    await renderApp("/app");
    for (const name of ["Missed since you were away", "Incoming mail", "Upcoming meetings"]) {
      const card = await screen.findByRole("region", { name });
      expect(within(card).getByRole("link").getAttribute("href")).toBe("/app/integrations");
    }
  });
});

describe("activity", () => {
  const today = "2026-12-08"; // a Tuesday; weeks start Monday
  function withActivity() {
    const days = Array.from({ length: 37 }, (_, i) => {
      const date = addDays("2026-11-25", i);
      const thisWeek = date > addDays(today, -7) && date <= today;
      const lastWeek = date > addDays(today, -14) && date <= addDays(today, -7);
      return { date, you: thisWeek ? 2 : lastWeek ? 1 : 0, assistant: thisWeek ? 1 : 0 };
    });
    api.summary.mockResolvedValue(
      fakeSummary({ localDate: today, activity: { weekStartsOn: 1, days } }),
    );
  }

  it("totals the last 7 days and compares with the week before, in words", async () => {
    withActivity();
    await renderApp("/app");
    const card = await screen.findByRole("region", { name: "Your activity" });
    expect(within(card).getByText("21")).toBeTruthy(); // 7 × (2 + 1)
    expect(within(card).getByText("+200%")).toBeTruthy(); // 21 vs 7
    expect(within(card).getByText("Assistant did 33%")).toBeTruthy();
  });

  it("switches between this week and this month", async () => {
    withActivity();
    const user = userEvent.setup();
    await renderApp("/app");
    const card = await screen.findByRole("region", { name: "Your activity" });
    const rows = () => within(card).getAllByRole("row").length - 1; // minus the header row
    expect(rows()).toBe(2); // Mon 7 and Tue 8 so far this week
    await user.click(within(card).getByRole("radio", { name: "Month" }));
    expect(rows()).toBe(8); // 1–8 December
  });

  it("explains an empty chart", async () => {
    await renderApp("/app");
    const card = await screen.findByRole("region", { name: "Your activity" });
    expect(within(card).getByText(/Nothing yet this week/)).toBeTruthy();
  });
});

describe("with mail and meetings", () => {
  const now = new Date();
  const inMinutes = (m: number) => new Date(now.getTime() + m * 60_000).toISOString();
  const mail = (
    n: number,
    priority: "urgent" | "important" | "normal" | "low",
    from: string,
    minutesAgo: number,
  ) => ({
    id: `8f1d6c2e-0000-4000-8000-00000000000${n}`,
    threadId: `thread_${n}`,
    fromName: from,
    fromEmail: `${from.toLowerCase()}@example.com`,
    subject: `Subject from ${from}`,
    receivedAt: inMinutes(-minutesAgo),
    priority,
  });

  beforeEach(() => {
    api.summary.mockResolvedValue(
      fakeSummary({
        gmail: { connected: true },
        calendar: { connected: true },
        incoming: [
          mail(1, "normal", "Bea", 5),
          mail(2, "urgent", "Asha", 30),
          mail(3, "important", "Cal", 60),
        ],
        upcoming: [
          {
            id: "8f1d6c2e-0000-4000-8000-000000000011",
            title: "Design review",
            startAt: inMinutes(5),
            endAt: inMinutes(35),
            meetUrl: "https://meet.google.com/abc-defg-hij",
          },
          {
            id: "8f1d6c2e-0000-4000-8000-000000000012",
            title: "Planning",
            startAt: inMinutes(120),
            endAt: inMinutes(150),
            meetUrl: "https://meet.google.com/xyz-abcd-efg",
          },
        ],
        stats: {
          unread: 12,
          urgent: 2,
          meetingsToday: 4,
          missedSinceAway: 0,
          aiActionsThisWeek: 0,
        },
      }),
    );
  });

  it("lists mail newest first with priority in words, linking to the thread", async () => {
    await renderApp("/app");
    const table = await screen.findByRole("region", { name: "Incoming mail" });
    const senders = () =>
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((r) => r.textContent ?? "");
    expect(senders()[0]).toContain("Bea");
    expect(within(table).getByText("Urgent")).toBeTruthy();
    expect(within(table).getByText("Important")).toBeTruthy();
    expect(
      within(table).getByRole("link", { name: "Subject from Asha" }).getAttribute("href"),
    ).toBe("/app/inbox/thread_2");
  });

  it("sorts by priority when asked", async () => {
    const user = userEvent.setup();
    await renderApp("/app");
    const table = await screen.findByRole("region", { name: "Incoming mail" });
    await user.click(within(table).getByRole("button", { name: "Priority" }));
    await user.click(within(table).getByRole("button", { name: "Priority" }));
    const header = within(table).getByRole("columnheader", { name: "Priority" });
    expect(header.getAttribute("aria-sort")).toBe("ascending");
    expect(within(table).getAllByRole("row")[1]?.textContent).toContain("Asha");
  });

  it("offers Join only for a meeting starting within 10 minutes", async () => {
    await renderApp("/app");
    const card = await screen.findByRole("region", { name: "Upcoming meetings" });
    const join = within(card).getAllByRole("link", { name: "Join" });
    expect(join).toHaveLength(1);
    expect(join[0]?.getAttribute("href")).toBe("https://meet.google.com/abc-defg-hij");
    expect(join[0]?.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("shows the counts", async () => {
    await renderApp("/app");
    const stats = await screen.findByRole("region", { name: "At a glance" });
    expect(within(stats).getByText("12")).toBeTruthy();
    expect(within(stats).getByText("2 urgent")).toBeTruthy();
    expect(within(stats).getByText("4")).toBeTruthy();
    expect(await screen.findByText("You're all caught up")).toBeTruthy();
  });
});

describe("app layout", () => {
  it("has a skip link, the main navigation and the account card", async () => {
    await renderApp("/app");
    expect(screen.getByRole("link", { name: "Skip to content" }).getAttribute("href")).toBe(
      "#main",
    );
    const nav = await screen.findByRole("link", { name: "Home" });
    expect(nav.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Inbox" }).getAttribute("href")).toBe("/app/inbox");
    expect(await screen.findByText("Priya Shah")).toBeTruthy();
    expect(screen.getByText("Free plan")).toBeTruthy();
  });

  it("logs out through Clerk and returns to the home page", async () => {
    const user = userEvent.setup();
    await renderApp("/app");
    await user.click(await screen.findByRole("button", { name: "Log out" }));
    expect(api.signOut).toHaveBeenCalledWith({ redirectUrl: "/" });
  });
});

describe("presence, time zone and errors", () => {
  it("reports the browser's time zone once", async () => {
    await renderApp("/app");
    await screen.findByRole("heading", { level: 1 });
    expect(api.syncTimeZone).toHaveBeenCalledOnce();
    expect(api.syncTimeZone.mock.calls[0]?.[0].timeZone).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
  });

  it("refetches the summary when the time zone changed", async () => {
    api.syncTimeZone.mockImplementationOnce(async ({ timeZone }) => ({ timeZone, changed: true }));
    await renderApp("/app");
    await vi.waitFor(() => expect(api.summary).toHaveBeenCalledTimes(2));
  });

  it("pings last-seen when the tab is hidden", async () => {
    await renderApp("/app");
    await screen.findByRole("heading", { level: 1 });
    expect(api.touch).not.toHaveBeenCalled();
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(api.touch).toHaveBeenCalledOnce();
    visibility.mockRestore();
  });

  it("shows a friendly page when the API can't be reached", async () => {
    api.summary.mockRejectedValue(new TypeError("Failed to fetch"));
    await renderApp("/app");
    expect(
      await screen.findByRole("heading", { name: "This page didn't load" }, { timeout: 4000 }),
    ).toBeTruthy();
    expect(screen.getByText(/couldn't reach the OneDesk server/)).toBeTruthy();
  });
});
