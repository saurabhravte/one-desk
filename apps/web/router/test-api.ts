/**
 * Fake tRPC API for tests. No app imports on purpose: `vi.mock("~/trpc/client")`
 * factories import this file, and anything that imported the app here would loop.
 */
import { vi } from "vitest";
import type { DashboardSummary } from "~/lib/dashboard-types";
import type { RouterContext } from "./context";

export function fakeSummary(overrides: Partial<DashboardSummary> = {}): DashboardSummary {
  return {
    greeting: { period: "morning", firstName: "Priya" },
    timeZone: "Asia/Kolkata",
    localDate: "2026-12-08",
    quote: { text: "Well begun is half done.", author: "Aristotle" },
    lastSeenAt: null,
    gmail: { connected: false },
    calendar: { connected: false },
    missed: { mail: [], meetings: [] },
    incoming: [],
    upcoming: [],
    stats: {
      unread: null,
      urgent: null,
      meetingsToday: null,
      missedSinceAway: 0,
      aiActionsThisWeek: 3,
    },
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

/** The fake API the current test renders against (read by the mocked hooks). */
export const api = {
  me: vi.fn(async () => ({ sessionId: "sess_1", user: { email: "priya@example.com" } })),
  summary: vi.fn(async () => fakeSummary()),
  touch: vi.fn(async () => ({ ok: true as const })),
  syncTimeZone: vi.fn(async ({ timeZone }: { timeZone: string }) => ({ timeZone, changed: false })),
};

function options(key: string, queryFn: () => Promise<unknown>) {
  return () => ({ queryKey: [key], queryFn });
}

export const fakeTrpc = {
  auth: { me: { queryOptions: options("auth.me", () => api.me()) } },
  health: { getHealth: { queryOptions: options("health", async () => ({ status: "healthy" })) } },
  dashboard: { summary: { queryOptions: options("dashboard.summary", () => api.summary()) } },
} as unknown as RouterContext["trpc"];

export const fakeClient = {
  user: {
    touch: { mutate: () => api.touch() },
    syncTimeZone: { mutate: (input: { timeZone: string }) => api.syncTimeZone(input) },
  },
};

/** For vi.mock("~/trpc/client", …): hooks get the fakes above. */
export const trpcClientMock = {
  useTRPC: () => fakeTrpc,
  useTRPCClient: () => fakeClient,
};

export function resetApi() {
  api.me.mockClear();
  api.summary.mockReset();
  api.summary.mockImplementation(async () => fakeSummary());
  api.touch.mockClear();
  api.syncTimeZone.mockClear();
}
