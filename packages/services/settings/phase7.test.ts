/**
 * Phase 7 services against the test database: the History page (filters, local dates,
 * cursor, chart) and its Undo; Settings (History-recorded, undoable, manual time zone wins
 * over the browser's); feature requests (shared, one vote each, "Former user"); billing
 * (Checkout signature, plan changes only from signed webhooks, duplicates ignored).
 */
import { createHmac } from "node:crypto";
import { eq, systemDb } from "@repo/database";
import {
  historyLogTable,
  paymentsTable,
  subscriptionsTable,
  userSettingsTable,
  usersTable,
} from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BillingService from "../billing";
import {
  setRazorpayConfigForTests,
  setRazorpayForTests,
  type RazorpayGateway,
} from "../clients/razorpay";
import FeatureRequestsService from "../feature-requests";
import HistoryService from "../history";
import HistoryUndoService from "../history/undo";
import UserService from "../user";
import { withUserTx } from "../utils/db-context";
import WebhooksService from "../webhooks";
import SettingsService from "./index";

const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services").admin;
const users = new UserService();
const history = new HistoryService();
const settings = new SettingsService(history);

async function seedUser(clerkId: string, firstName = "Priya", lastName: string | null = "Shah") {
  const { userId } = await users.upsertFromClerkProfile({
    clerkId,
    email: `${clerkId}@example.test`,
    firstName,
    lastName,
    imageUrl: null,
  });
  return userId;
}

async function logAt(userId: string, at: string, entry: Parameters<HistoryService["log"]>[2]) {
  const { id } = await withUserTx(userId, (tx) => history.log(tx, userId, entry));
  await systemDb
    .update(historyLogTable)
    .set({ createdAt: new Date(at) })
    .where(eq(historyLogTable.id, id));
  return id;
}

beforeEach(async () => {
  await truncateAppTables(adminUrl);
});

describe("the History page", () => {
  it("filters by kind, who did it and local dates, newest first, page by page", async () => {
    const me = await seedUser("user_me");
    const other = await seedUser("user_other");
    await settings.update(me, { timeZone: "Asia/Kolkata" });
    await logAt(me, "2026-12-20T20:00:00Z", {
      action: "email_archived",
      source: "user",
      summary: "Archived 1 conversation",
      metadata: { threads: 1, secretToken: "x" },
    });
    await logAt(me, "2026-12-21T05:00:00Z", {
      action: "event_created",
      source: "ai",
      summary: "Created “Standup”",
    });
    await logAt(other, "2026-12-21T05:00:00Z", { action: "login", source: "user", summary: "x" });

    const all = await history.list(me, { limit: 2 });
    // The settings change is newest (now), then the event, then the archive.
    expect(all.items.map((i) => i.action)).toEqual(["settings_changed", "event_created"]);
    const next = await history.list(me, { limit: 2, cursor: all.nextCursor! });
    expect(next.items.map((i) => i.summary)).toEqual(["Archived 1 conversation"]);
    expect(next.items[0]!.details).toEqual([{ label: "Conversations", value: "1" }]);
    expect(next.nextCursor).toBeNull();

    expect((await history.list(me, { categories: ["calendar"], limit: 25 })).items).toHaveLength(1);
    expect((await history.list(me, { source: "ai", limit: 25 })).items[0]!.category).toBe(
      "calendar",
    );
    // 20:00 UTC on the 20th is already the 21st in India.
    const day = await history.list(me, { from: "2026-12-21", to: "2026-12-21", limit: 25 });
    expect(day.items.map((i) => i.action).sort()).toEqual(["email_archived", "event_created"]);
  });

  it("counts actions per local day and kind for the chart", async () => {
    const me = await seedUser("user_me");
    const now = new Date("2026-12-26T10:00:00Z");
    await logAt(me, "2026-12-25T09:00:00Z", { action: "email_sent", source: "user", summary: "x" });
    await logAt(me, "2026-12-25T09:30:00Z", { action: "ai_action", source: "ai", summary: "x" });
    await logAt(me, "2026-11-01T09:30:00Z", { action: "login", source: "user", summary: "old" });
    const stats = await history.stats(me, 7, now);
    expect(stats.days).toHaveLength(7);
    expect(stats.days.at(-2)).toEqual({
      date: "2026-12-25",
      mail: 1,
      calendar: 0,
      assistant: 1,
      apps: 0,
      account: 0,
    });
    expect(stats.totals).toEqual({ you: 1, assistant: 1 });
  });

  it("undoes through the right service once, and refuses what it can't undo", async () => {
    const me = await seedUser("user_me");
    const gmail = {
      archive: vi.fn(),
      unarchive: vi.fn(async () => ({ count: 1 })),
      trash: vi.fn(),
      restore: vi.fn(),
      markRead: vi.fn(),
      star: vi.fn(),
      setLabel: vi.fn(),
    };
    const calendar = { deleteEvent: vi.fn(async () => ({ deleted: {} as never, notified: 2 })) };
    const undo = new HistoryUndoService(gmail as never, calendar as never, settings);

    const archived = await logAt(me, new Date().toISOString(), {
      action: "email_archived",
      source: "user",
      summary: "Archived 2 conversations",
      undoable: true,
      undoPayload: { threadIds: ["t1", "t2"], inverse: "unarchive" },
    });
    const event = await logAt(me, new Date().toISOString(), {
      action: "event_created",
      source: "user",
      summary: "Created “Call”",
      metadata: { guests: 2 },
      undoable: true,
      undoPayload: { eventId: "8f1d6c2e-0000-4000-8000-000000000001", inverse: "deleteEvent" },
    });
    const old = await logAt(me, "2026-01-01T00:00:00Z", {
      action: "email_archived",
      source: "user",
      summary: "Long ago",
      undoable: true,
      undoPayload: { threadIds: ["t9"], inverse: "unarchive" },
    });

    const listed = await history.list(me, { limit: 25 });
    const byId = new Map(listed.items.map((i) => [i.id, i]));
    expect(byId.get(event)?.undoWarning).toMatch(/tells your guests/);
    expect(byId.get(old)?.canUndo).toBe(false);

    expect(await undo.undo(me, archived)).toEqual({ message: "Undone: Archived 2 conversations" });
    expect(gmail.unarchive).toHaveBeenCalledWith(me, ["t1", "t2"]);
    await expect(undo.undo(me, archived)).rejects.toMatchObject({
      userMessage: "That was already undone.",
    });
    await undo.undo(me, event);
    expect(calendar.deleteEvent).toHaveBeenCalledWith(me, "8f1d6c2e-0000-4000-8000-000000000001");
    await expect(undo.undo(me, old)).rejects.toMatchObject({
      userMessage: "This one can't be undone from History.",
    });

    // Someone else's entry is "not found"; a failed inverse can be tried again.
    const other = await seedUser("user_other");
    await expect(undo.undo(other, event)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const fails = await logAt(me, new Date().toISOString(), {
      action: "email_archived",
      source: "user",
      summary: "Archived",
      undoable: true,
      undoPayload: { threadIds: ["t3"], inverse: "unarchive" },
    });
    gmail.unarchive.mockRejectedValueOnce(new Error("Gmail down"));
    await expect(undo.undo(me, fails)).rejects.toThrow("Gmail down");
    await expect(undo.undo(me, fails)).resolves.toMatchObject({ message: "Undone: Archived" });
  });
});

describe("Settings", () => {
  it("saves changes, records them, and History's Undo puts them back", async () => {
    const me = await seedUser("user_me");
    const undo = new HistoryUndoService({} as never, {} as never, settings);
    const after = await settings.update(me, { theme: "dark", undoSendSeconds: 20 });
    expect(after).toMatchObject({ theme: "dark", undoSendSeconds: 20 });
    const [entry] = (await history.list(me, { limit: 1 })).items;
    expect(entry).toMatchObject({
      summary: "Changed settings: theme and undo send",
      canUndo: true,
    });
    await undo.undo(me, entry!.id);
    expect(await settings.get(me)).toMatchObject({ theme: "system", undoSendSeconds: 10 });
    await expect(settings.update(me, { undoSendSeconds: 7 })).rejects.toThrow();
  });

  it("stops following the browser's time zone once one is chosen by hand (D64)", async () => {
    const me = await seedUser("user_me");
    expect(await users.syncTimeZone(me, "Europe/Paris")).toMatchObject({ changed: true });
    await settings.update(me, { timeZone: "Asia/Kolkata" });
    expect(await users.syncTimeZone(me, "Europe/Berlin")).toMatchObject({ changed: false });
    expect(await settings.get(me)).toMatchObject({
      timeZone: "Asia/Kolkata",
      timeZoneAuto: false,
    });
    await settings.update(me, { timeZoneAuto: true });
    expect(await users.syncTimeZone(me, "Europe/Berlin")).toMatchObject({ changed: true });
  });
});

describe("feature requests", () => {
  const requests = new FeatureRequestsService(history);

  it("are shared, voted on once per person, sorted by votes, and outlive their author", async () => {
    const me = await seedUser("user_me", "Priya", "Shah");
    const sam = await seedUser("user_sam", "Sam", null);
    const dark = await requests.create(me, { title: "Dark mode", details: "", type: "feature" });
    const offline = await requests.create(sam, { title: "Offline", details: "", type: "bug" });
    expect(dark.author).toBe("You");

    await requests.vote(sam, dark.id, true);
    await requests.vote(sam, dark.id, true); // twice changes nothing
    expect(await requests.vote(me, dark.id, true)).toEqual({ votes: 2, voted: true });

    const seenBySam = await requests.list(sam, { sort: "top", limit: 50 });
    expect(seenBySam.items.map((r) => [r.title, r.votes, r.voted, r.author])).toEqual([
      ["Dark mode", 2, true, "Priya S."],
      ["Offline", 0, false, "You"],
    ]);
    expect(await requests.vote(sam, dark.id, false)).toEqual({ votes: 1, voted: false });

    await requests.setStatus(offline.id, "planned");
    await users.deleteByClerkId("user_sam");
    const left = await requests.list(me, { sort: "new", limit: 50 });
    expect(left.items.find((r) => r.id === offline.id)).toMatchObject({
      author: "Former user",
      status: "planned",
    });
    await expect(
      requests.vote(me, "8f1d6c2e-0000-4000-8000-000000000009", true),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("billing", () => {
  const config = {
    keyId: "rzp_test_ABC123",
    keySecret: "key_secret_for_tests",
    webhookSecret: "webhook_secret_for_tests",
    proPlanId: "plan_PRO1",
  };
  const billing = new BillingService(history);
  const webhooks = new WebhooksService(users, history, billing);
  let gateway: RazorpayGateway & { createSubscription: ReturnType<typeof vi.fn> };

  const signed = (body: object) => {
    const raw = Buffer.from(JSON.stringify(body));
    return {
      raw,
      signature: createHmac("sha256", config.webhookSecret).update(raw).digest("hex"),
    };
  };
  const event = (name: string, status: string, payment?: object) => ({
    event: name,
    payload: {
      subscription: { entity: { id: "sub_TEST1", status, current_end: 1798761600 } },
      ...(payment ? { payment: { entity: payment } } : {}),
    },
  });

  beforeEach(() => {
    setRazorpayConfigForTests(config);
    gateway = {
      createSubscription: vi.fn(async () => ({ id: "sub_TEST1", status: "created" })),
      cancelSubscription: vi.fn(async () => ({ id: "sub_TEST1", status: "active" })),
    };
    setRazorpayForTests(gateway);
  });
  afterEach(() => {
    setRazorpayConfigForTests(undefined);
    setRazorpayForTests(null);
  });

  it("goes Pro only when a signed webhook says so, and records the payment once", async () => {
    const me = await seedUser("user_me");
    const checkout = await billing.startCheckout(me);
    expect(checkout).toMatchObject({ subscriptionId: "sub_TEST1", keyId: "rzp_test_ABC123" });
    expect(gateway.createSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ planId: "plan_PRO1", notes: { app: "onedesk" } }),
    );

    // Checkout's answer: a correct signature only means "activating".
    const signature = createHmac("sha256", config.keySecret)
      .update("pay_P1|sub_TEST1")
      .digest("hex");
    await expect(
      billing.confirmCheckout(me, { paymentId: "pay_P1", subscriptionId: "sub_TEST1", signature }),
    ).resolves.toEqual({ status: "activating" });
    await expect(
      billing.confirmCheckout(me, {
        paymentId: "pay_P2",
        subscriptionId: "sub_TEST1",
        signature,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect((await billing.overview(me)).plan).toBe("free");

    // A forged webhook changes nothing.
    const forged = signed(event("subscription.activated", "active"));
    expect(
      await webhooks.handleRazorpay(forged.raw, { signature: "00".repeat(32), eventId: "evt_1" }),
    ).toEqual({ status: "rejected", reason: "invalid-signature" });

    const charged = signed(
      event("subscription.charged", "active", {
        id: "pay_P1",
        amount: 49900,
        currency: "INR",
        status: "captured",
      }),
    );
    expect(
      await webhooks.handleRazorpay(charged.raw, {
        signature: charged.signature,
        eventId: "evt_2",
      }),
    ).toEqual({ status: "processed", eventType: "subscription.charged" });
    expect(
      await webhooks.handleRazorpay(charged.raw, {
        signature: charged.signature,
        eventId: "evt_2",
      }),
    ).toMatchObject({ status: "skipped", reason: "duplicate" });

    const overview = await billing.overview(me);
    expect(overview).toMatchObject({
      plan: "pro",
      configured: true,
      subscription: { status: "active", currentPeriodEnd: "2027-01-01T00:00:00.000Z" },
    });
    expect(overview.payments).toEqual([
      expect.objectContaining({ amount: 49900, currency: "INR", status: "captured" }),
    ]);
    await expect(billing.startCheckout(me)).rejects.toMatchObject({ code: "CONFLICT" });

    // Cancel: Pro stays until the paid month ends; the ending webhook moves to Free.
    await billing.cancel(me);
    expect(gateway.cancelSubscription).toHaveBeenCalledWith("sub_TEST1", true);
    expect((await billing.overview(me)).plan).toBe("pro");
    const ended = signed(event("subscription.cancelled", "cancelled"));
    await webhooks.handleRazorpay(ended.raw, { signature: ended.signature, eventId: "evt_3" });
    expect((await billing.overview(me)).plan).toBe("free");
    const lines = await systemDb
      .select({ summary: historyLogTable.summary })
      .from(historyLogTable)
      .where(eq(historyLogTable.action, "plan_changed"));
    expect(lines.map((l) => l.summary)).toContain("Pro is on. Thank you!");
    expect(await systemDb.select().from(paymentsTable)).toHaveLength(1);
  });

  it("ignores events for subscriptions it didn't start, and says when billing is off", async () => {
    await seedUser("user_me");
    const stray = signed(event("subscription.activated", "active"));
    expect(
      await webhooks.handleRazorpay(stray.raw, { signature: stray.signature, eventId: "evt_9" }),
    ).toMatchObject({ status: "skipped" });
    expect(await systemDb.select().from(subscriptionsTable)).toEqual([]);
    expect(
      (await systemDb.select({ plan: usersTable.plan }).from(usersTable)).map((u) => u.plan),
    ).toEqual(["free"]);

    setRazorpayConfigForTests(null);
    setRazorpayForTests(null);
    const me = (await systemDb.select({ id: usersTable.id }).from(usersTable))[0]!.id;
    await expect(billing.startCheckout(me)).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
    expect((await billing.overview(me)).configured).toBe(false);
    expect(
      await webhooks.handleRazorpay(stray.raw, { signature: stray.signature, eventId: "evt_10" }),
    ).toEqual({ status: "rejected", reason: "not-configured" });
    // Settings rows exist for every user (used by the overview's local day).
    expect(await systemDb.select().from(userSettingsTable)).toHaveLength(1);
  });
});
