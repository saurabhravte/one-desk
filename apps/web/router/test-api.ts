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
    activity: { weekStartsOn: 1, days: [] },
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

/** This device plus two others, as auth.sessions returns them (current first). */
export function fakeSessions() {
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const device = (
    browser: string | null,
    deviceType: string | null,
    isMobile: boolean,
    city: string | null,
  ) => ({
    browser,
    deviceType,
    isMobile,
    city,
    country: city ? "IN" : null,
  });
  return [
    {
      id: "sess_1",
      isCurrent: true,
      lastActiveAt: ago(0),
      createdAt: ago(600),
      device: device("Chrome", "Windows", false, "Pune"),
    },
    {
      id: "sess_2",
      isCurrent: false,
      lastActiveAt: ago(90),
      createdAt: ago(9000),
      device: device("Safari", "iPhone", true, "Mumbai"),
    },
    {
      id: "sess_3",
      isCurrent: false,
      lastActiveAt: ago(3 * 24 * 60),
      createdAt: ago(20000),
      device: device(null, null, false, null),
    },
  ];
}

/** The fake API the current test renders against (read by the mocked hooks). */
export const api = {
  me: vi.fn(async () => ({
    sessionId: "sess_1",
    user: {
      id: "8f1d6c2e-0000-4000-8000-0000000000aa",
      email: "priya@example.com",
      firstName: "Priya",
      lastName: "Shah",
      imageUrl: null,
      plan: "free" as const,
      role: "user" as const,
    },
  })),
  signOut: vi.fn<(options?: { redirectUrl?: string }) => Promise<void>>(async () => undefined),
  summary: vi.fn(async () => fakeSummary()),
  sessions: vi.fn(async () => fakeSessions()),
  revokeSession: vi.fn<(input: { sessionId: string }) => Promise<{ ok: true }>>(async () => ({
    ok: true as const,
  })),
  touch: vi.fn(async () => ({ ok: true as const })),
  syncTimeZone: vi.fn(async ({ timeZone }: { timeZone: string }) => ({ timeZone, changed: false })),
};

function options(key: string, queryFn: () => Promise<unknown>) {
  return () => ({ queryKey: [key], queryFn });
}

export const fakeTrpc = {
  auth: {
    me: { queryOptions: options("auth.me", () => api.me()) },
    sessions: { queryOptions: options("auth.sessions", () => api.sessions()) },
  },
  health: { getHealth: { queryOptions: options("health", async () => ({ status: "healthy" })) } },
  dashboard: { summary: { queryOptions: options("dashboard.summary", () => api.summary()) } },
} as unknown as RouterContext["trpc"];

export const fakeClient = {
  auth: {
    revokeSession: { mutate: (input: { sessionId: string }) => api.revokeSession(input) },
  },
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

/** For vi.mock("@clerk/nextjs", …) in tests that render the app layout. */
export const clerkMock = {
  useClerk: () => ({ signOut: api.signOut }),
};

export function resetApi() {
  api.signOut.mockClear();
  api.me.mockClear();
  api.summary.mockReset();
  api.summary.mockImplementation(async () => fakeSummary());
  api.sessions.mockReset();
  api.sessions.mockImplementation(async () => fakeSessions());
  api.revokeSession.mockReset();
  api.revokeSession.mockImplementation(async () => ({ ok: true as const }));
  api.touch.mockClear();
  api.syncTimeZone.mockClear();
}