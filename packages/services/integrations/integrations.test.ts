/**
 * IntegrationsService (T2.3, T2.5, T2.7) against the test database with a fake
 * Corsair gateway: status follows Corsair, a lost grant becomes needs_reconnect,
 * connect links keep an allowlisted return address, history records connect and
 * disconnect, and people never see each other's connections.
 */
import { and, eq, systemDb } from "@repo/database";
import { connectedAccountsTable, historyLogTable } from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CorsairConnectionState, CorsairGateway, CorsairPluginId } from "../clients/corsair";
import { createFakeCalendar, createFakeMailbox } from "../fake-corsair";
import HistoryService from "../history";
import UserService from "../user";
import IntegrationsService, { PENDING_CONNECT_TTL_MS, nextStatus } from "./index";
import { integrationsOverviewSchema } from "./model";

const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services").admin;
const users = new UserService();

/** In-memory Corsair: per tenant, per plugin state and email. */
function fakeCorsair() {
  const state = new Map<string, Partial<Record<CorsairPluginId, CorsairConnectionState>>>();
  const emails = new Map<string, string>();
  const gateway = {
    gmail: createFakeMailbox().gateway,
    calendar: createFakeCalendar().gateway,
    connectionStatus: vi.fn(async (tenantId: string) => ({
      gmail: "missing_credentials" as const,
      googlecalendar: "missing_credentials" as const,
      ...state.get(tenantId),
    })),
    createConnectLink: vi.fn(async (tenantId: string, plugin: CorsairPluginId) => ({
      connectUrl: `https://hub.corsair.test/connect/${plugin}?t=${tenantId.slice(0, 8)}`,
      expiresAt: null,
    })),
    disconnect: vi.fn(async (tenantId: string, plugin: CorsairPluginId) => {
      const was = state.get(tenantId)?.[plugin] === "connected";
      state.set(tenantId, { ...state.get(tenantId), [plugin]: "missing_credentials" });
      return { disconnected: was };
    }),
    accountEmail: vi.fn(async (tenantId: string, plugin: CorsairPluginId) =>
      plugin === "gmail" ? (emails.get(tenantId) ?? null) : null,
    ),
    deliveryHandler: vi.fn(),
  } satisfies CorsairGateway;
  return {
    gateway,
    set(tenantId: string, plugin: CorsairPluginId, value: CorsairConnectionState, email?: string) {
      state.set(tenantId, { ...state.get(tenantId), [plugin]: value });
      if (email) emails.set(tenantId, email);
    },
  };
}

let corsair: ReturnType<typeof fakeCorsair>;
let service: IntegrationsService;

async function seedUser(clerkId = `user_${Math.random().toString(36).slice(2)}`) {
  const { userId } = await users.upsertFromClerkProfile({
    clerkId,
    email: `${clerkId}@example.test`,
    firstName: "Priya",
    lastName: null,
    imageUrl: null,
  });
  return userId;
}

async function row(userId: string, provider: "gmail" | "google_calendar") {
  const [r] = await systemDb
    .select()
    .from(connectedAccountsTable)
    .where(
      and(eq(connectedAccountsTable.userId, userId), eq(connectedAccountsTable.provider, provider)),
    );
  return r;
}

async function history(userId: string) {
  return systemDb
    .select({ action: historyLogTable.action, summary: historyLogTable.summary })
    .from(historyLogTable)
    .where(eq(historyLogTable.userId, userId));
}

function app(overview: Awaited<ReturnType<IntegrationsService["overview"]>>, provider: string) {
  return overview.apps.find((a) => a.provider === provider)!;
}

beforeEach(async () => {
  await truncateAppTables(adminUrl);
  corsair = fakeCorsair();
  service = new IntegrationsService(new HistoryService(), () => corsair.gateway);
});

describe("nextStatus", () => {
  const now = new Date("2026-12-11T12:00:00Z");
  const fresh = { startedAt: new Date(now.getTime() - 60_000), everConnected: false };
  const stale = {
    startedAt: new Date(now.getTime() - PENDING_CONNECT_TTL_MS - 1),
    everConnected: false,
  };

  it.each([
    [undefined, "connected", fresh, "connected"],
    [undefined, "missing_credentials", fresh, "not_connected"],
    ["connected", "missing_credentials", fresh, "needs_reconnect"],
    ["connected", "not_connected", fresh, "needs_reconnect"],
    ["connecting", "missing_credentials", fresh, "connecting"],
    ["connecting", "missing_credentials", stale, "not_connected"],
    ["connecting", "missing_credentials", { ...stale, everConnected: true }, "needs_reconnect"],
    ["needs_reconnect", "connected", fresh, "connected"],
    ["disconnected", "missing_credentials", fresh, "disconnected"],
    ["needs_reconnect", "missing_credentials", fresh, "needs_reconnect"],
  ] as const)("%s + Corsair %s → %s", (current, state, pending, expected) => {
    expect(nextStatus(current, state, pending, now)).toBe(expected);
  });
});

describe("overview", () => {
  it("lists every app; only Gmail and Calendar can be connected today", async () => {
    const userId = await seedUser();
    const overview = integrationsOverviewSchema.parse(await service.overview(userId));
    expect(overview.configured).toBe(true);
    expect(overview.apps.map((a) => a.provider)).toEqual([
      "gmail",
      "google_calendar",
      "google_meet",
      "google_drive",
      "google_sheets",
      "google_docs",
      "slack",
      "github",
      "jira",
    ]);
    expect(overview.apps.filter((a) => a.available).map((a) => a.name)).toEqual([
      "Gmail",
      "Google Calendar",
    ]);
    expect(overview.apps.every((a) => a.status === "not_connected")).toBe(true);
  });

  it("says so when Corsair isn't set up on this server", async () => {
    const userId = await seedUser();
    const off = new IntegrationsService(new HistoryService(), () => null);
    expect((await off.overview(userId)).configured).toBe(false);
    await expect(off.createConnectLink(userId, "gmail")).rejects.toMatchObject({
      userMessage: "Connecting apps isn't set up on this server yet.",
    });
  });

  it("still loads when Corsair can't be reached", async () => {
    const userId = await seedUser();
    corsair.gateway.connectionStatus.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    expect(app(await service.overview(userId), "gmail").status).toBe("not_connected");
  });
});

describe("connecting", () => {
  it("creates a Hub link and remembers where to return", async () => {
    const userId = await seedUser();
    const { connectUrl } = await service.createConnectLink(userId, "gmail", "/app/inbox");
    expect(connectUrl).toMatch(/^https:\/\/hub\.corsair\.test\/connect\/gmail/);
    expect(corsair.gateway.createConnectLink).toHaveBeenCalledWith(userId, "gmail");
    const r = await row(userId, "gmail");
    expect(r).toMatchObject({ status: "connecting", returnTo: "http://localhost:3000/app/inbox" });
    expect(app(await service.overview(userId), "gmail").status).toBe("connecting");
  });

  it("refuses a return address outside the app before calling Corsair", async () => {
    const userId = await seedUser();
    await expect(
      service.createConnectLink(userId, "gmail", "https://evil.example/app"),
    ).rejects.toMatchObject({ userMessage: "That return address isn't allowed." });
    expect(corsair.gateway.createConnectLink).not.toHaveBeenCalled();
    expect(await row(userId, "gmail")).toBeUndefined();
  });

  it("never sends the browser to a non-web connect URL", async () => {
    const userId = await seedUser();
    corsair.gateway.createConnectLink.mockResolvedValueOnce({
      connectUrl: "javascript:alert(1)",
      expiresAt: null,
    });
    await expect(service.createConnectLink(userId, "gmail")).rejects.toMatchObject({
      code: "BAD_GATEWAY",
    });
    expect(await row(userId, "gmail")).toBeUndefined();
  });

  it("turns a Hub failure into plain words", async () => {
    const userId = await seedUser();
    corsair.gateway.createConnectLink.mockRejectedValueOnce(new Error("hub down"));
    await expect(service.createConnectLink(userId, "google_calendar")).rejects.toMatchObject({
      userMessage: "We couldn't reach Corsair. Try again.",
    });
  });

  it("finishes: status connected, address saved, history logged, return address handed back once", async () => {
    const userId = await seedUser();
    await service.createConnectLink(userId, "gmail", "/app/inbox");
    corsair.set(userId, "gmail", "connected", "priya@gmail.test");

    const finished = await service.finishConnect(userId);
    expect(finished).toEqual({
      returnTo: "http://localhost:3000/app/inbox",
      provider: "gmail",
      status: "connected",
    });
    const gmail = app(await service.overview(userId), "gmail");
    expect(gmail).toMatchObject({ status: "connected", accountEmail: "priya@gmail.test" });
    expect(gmail.connectedAt).not.toBeNull();
    expect(await history(userId)).toEqual([
      { action: "integration_connected", summary: "Connected Gmail" },
    ]);

    // Second visit to the return page: nothing pending, so the default page.
    expect(await service.finishConnect(userId)).toEqual({
      returnTo: "http://localhost:3000/app/integrations",
      provider: null,
      status: null,
    });
    // Reconciling again doesn't log a second "Connected".
    await service.overview(userId);
    expect(await history(userId)).toHaveLength(1);
  });

  it("reports 'connecting' when the person is back before the Hub's delivery", async () => {
    const userId = await seedUser();
    await service.createConnectLink(userId, "google_calendar");
    expect(await service.finishConnect(userId)).toMatchObject({
      provider: "google_calendar",
      status: "connecting",
    });
  });

  it("gives up on a connect link that was never finished", async () => {
    const userId = await seedUser();
    const started = new Date("2026-12-11T09:00:00Z");
    await service.createConnectLink(userId, "gmail", undefined, started);
    const later = new Date(started.getTime() + PENDING_CONNECT_TTL_MS + 1000);
    expect(app(await service.overview(userId, later), "gmail").status).toBe("not_connected");
    expect(await row(userId, "gmail")).toMatchObject({ returnTo: null, connectStartedAt: null });
  });
});

describe("losing access (T2.5)", () => {
  async function connected() {
    const userId = await seedUser();
    corsair.set(userId, "gmail", "connected", "priya@gmail.test");
    await service.overview(userId);
    return userId;
  }

  it("shows needs_reconnect with plain words when Google access stops working", async () => {
    const userId = await connected();
    corsair.set(userId, "gmail", "missing_credentials");
    const gmail = app(await service.overview(userId), "gmail");
    expect(gmail).toMatchObject({
      status: "needs_reconnect",
      accountEmail: null,
      errorMessage: "OneDesk can't reach Gmail any more. Reconnect to keep it working.",
    });
  });

  it("maps Corsair's errors for Gmail and Calendar services", async () => {
    const userId = await connected();
    const { AuthMissingError, ReconnectRequiredError } = await import("corsair");

    const reconnect = new ReconnectRequiredError({
      connectUrl: null,
      plugin: "gmail",
      tenantId: userId,
    });
    const mapped = await service.translateCorsairError(userId, "gmail", reconnect);
    expect(mapped).toMatchObject({
      code: "PRECONDITION_FAILED",
      userMessage: "Reconnect Gmail to keep going.",
    });
    expect((await row(userId, "gmail"))?.status).toBe("needs_reconnect");

    const missing = Object.assign(Object.create(AuthMissingError.prototype) as Error, {
      reason: undefined,
    });
    expect(await service.translateCorsairError(userId, "google_calendar", missing)).toMatchObject({
      userMessage: "Connect Google Calendar first.",
    });

    const other = new Error("rate limited");
    expect(await service.translateCorsairError(userId, "gmail", other)).toBe(other);
  });

  it("reconnecting brings it back to connected", async () => {
    const userId = await connected();
    corsair.set(userId, "gmail", "missing_credentials");
    await service.overview(userId);
    await service.createConnectLink(userId, "gmail");
    expect((await row(userId, "gmail"))?.status).toBe("connecting");
    corsair.set(userId, "gmail", "connected");
    expect(app(await service.overview(userId), "gmail").status).toBe("connected");
  });
});

describe("disconnecting", () => {
  it("removes access in Corsair, clears the address and logs it", async () => {
    const userId = await seedUser();
    corsair.set(userId, "gmail", "connected", "priya@gmail.test");
    await service.overview(userId);

    await service.disconnect(userId, "gmail");
    expect(corsair.gateway.disconnect).toHaveBeenCalledWith(userId, "gmail");
    expect(await row(userId, "gmail")).toMatchObject({
      status: "disconnected",
      accountEmail: null,
      connectedAt: null,
    });
    expect(app(await service.overview(userId), "gmail").status).toBe("disconnected");
    expect((await history(userId)).map((h) => h.summary)).toEqual([
      "Connected Gmail",
      "Disconnected Gmail",
    ]);
  });

  it("doesn't log a disconnect for an app that wasn't connected", async () => {
    const userId = await seedUser();
    await service.disconnect(userId, "google_calendar");
    expect(await history(userId)).toEqual([]);
  });

  it("keeps the row unchanged when Corsair fails", async () => {
    const userId = await seedUser();
    corsair.set(userId, "gmail", "connected");
    await service.overview(userId);
    corsair.gateway.disconnect.mockRejectedValueOnce(new Error("db down"));
    await expect(service.disconnect(userId, "gmail")).rejects.toMatchObject({
      code: "BAD_GATEWAY",
    });
    expect((await row(userId, "gmail"))?.status).toBe("connected");
  });
});

describe("isolation", () => {
  it("only ever reads and changes the caller's own connections", async () => {
    const ann = await seedUser("user_ann");
    const bob = await seedUser("user_bob");
    corsair.set(ann, "gmail", "connected", "ann@gmail.test");
    await service.overview(ann);
    await service.createConnectLink(bob, "gmail", "/app/inbox");

    expect(app(await service.overview(bob), "gmail")).toMatchObject({
      status: "connecting",
      accountEmail: null,
    });
    await service.disconnect(bob, "gmail");
    expect((await row(ann, "gmail"))?.status).toBe("connected");
    expect(
      corsair.gateway.connectionStatus.mock.calls.every(([id]) => id === ann || id === bob),
    ).toBe(true);
  });
});