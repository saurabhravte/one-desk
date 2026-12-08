/**
 * Dashboard (T1.28b, PRD FR-D1–D4, DESIGN §5): everything shown comes from
 * dashboard.summary; empty states point to Connect; presence pings and the browser
 * time zone are reported.
 */
import { act, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetTimeZoneSyncForTests } from "~/hooks/use-time-zone-sync";
import { api, fakeSummary, renderApp, resetApi } from "~/router/testing";
import { greetingText } from "./greeting-card";

vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);

beforeEach(() => {
  resetApi();
  resetTimeZoneSyncForTests();
});

afterEach(() => {
  vi.useRealTimers();
});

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
    expect(screen.queryByRole("figure")).toBeNull();
  });
});

describe("before Gmail and Calendar are connected", () => {
  it("shows dashes for counts it can't know, and real ones it can", async () => {
    await renderApp("/app");
    const stats = await screen.findByRole("region", { name: "At a glance" });
    expect(within(stats).getAllByText("Not available")).toHaveLength(3);
    expect(within(stats).getByText("3")).toBeTruthy();
  });

  it("points every empty column to Connect", async () => {
    await renderApp("/app");
    for (const name of ["Missed since you were away", "Incoming mail", "Upcoming meetings"]) {
      const column = await screen.findByRole("region", { name });
      const link = within(column).getByRole("link");
      expect(link.getAttribute("href")).toBe("/app/integrations");
    }
  });
});

describe("with data", () => {
  const now = new Date();
  const inMinutes = (m: number) => new Date(now.getTime() + m * 60_000).toISOString();

  beforeEach(() => {
    api.summary.mockResolvedValue(
      fakeSummary({
        gmail: { connected: true },
        calendar: { connected: true },
        incoming: [
          {
            id: "8f1d6c2e-0000-4000-8000-000000000001",
            threadId: "thread_1",
            fromName: "Asha",
            fromEmail: "asha@example.com",
            subject: "Contract needs your signature",
            receivedAt: now.toISOString(),
            priority: "urgent",
          },
        ],
        upcoming: [
          {
            id: "8f1d6c2e-0000-4000-8000-000000000002",
            title: "Design review",
            startAt: inMinutes(5),
            endAt: inMinutes(35),
            meetUrl: "https://meet.google.com/abc-defg-hij",
          },
          {
            id: "8f1d6c2e-0000-4000-8000-000000000003",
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

  it("lists mail with its priority as text and links to the thread", async () => {
    await renderApp("/app");
    const column = await screen.findByRole("region", { name: "Incoming mail" });
    expect(within(column).getByText("Urgent")).toBeTruthy();
    const link = within(column).getByRole("link", { name: /Asha/ });
    expect(link.getAttribute("href")).toBe("/app/inbox/thread_1");
  });

  it("offers Join only for a meeting starting within 10 minutes", async () => {
    await renderApp("/app");
    const column = await screen.findByRole("region", { name: "Upcoming meetings" });
    const join = within(column).getAllByRole("link", { name: "Join" });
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
  });

  it("says when you're all caught up", async () => {
    await renderApp("/app");
    expect(await screen.findByText("You're all caught up")).toBeTruthy();
  });
});

describe("presence and time zone", () => {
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
});
