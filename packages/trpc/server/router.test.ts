/**
 * Router-wide security guards (SECURITY §2–§4, T1.23–T1.24, T1.31):
 *  - every procedure except health.* refuses a request without a valid session;
 *  - no input schema accepts a user id (the user always comes from the token);
 *  - publicProcedure is used only by the health route;
 *  - a valid session reaches the procedures, and errors stay plain-language.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { eq, systemDb } from "@repo/database";
import { historyLogTable, userSettingsTable, usersTable } from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { signTestSessionToken } from "@repo/services/testing";
import { DELETE_ACCOUNT_CONFIRMATION } from "@repo/services/user/model";
import { TRPCError } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const clerk = vi.hoisted(() => ({ deleteClerkUser: vi.fn(async (_id: string) => undefined) }));
vi.mock("@repo/services/clients/clerk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@repo/services/clients/clerk")>()),
  // Never reach Clerk from tests.
  deleteClerkUser: clerk.deleteClerkUser,
  getClerkUser: vi.fn(async () => {
    throw new Error("tests must seed users instead of fetching them from Clerk");
  }),
}));

import {
  setApprovalsForTests,
  setAppsForTests,
  setCorsairForTests,
  type CorsairGateway,
} from "@repo/services/clients/corsair";
import {
  createFakeApprovals,
  createFakeApps,
  createFakeCalendar,
  createFakeMailbox,
  timedEvent,
} from "@repo/services/fake-corsair";
import { RecordingQueue, setJobQueue } from "@repo/services/utils/jobs";
import { connectedAccountsTable, emailsTable } from "@repo/database/schema";
import { composeService, gmailService } from "./services";
import { createContext, createContextFromToken, serverRouter } from "./index";
import { MemoryHub, setRealtime } from "@repo/services/realtime";
import { userService } from "./services";
import { tRPCContext } from "./trpc";

const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_trpc").admin;
const createCaller = tRPCContext.createCallerFactory(serverRouter);

type AnyProcedure = { _def: { type: string; inputs: unknown[] } };
const procedures = Object.entries(
  serverRouter._def.procedures as unknown as Record<string, AnyProcedure>,
);
const PUBLIC_PREFIXES = ["health."];

function procedureAt(caller: unknown, path: string): (input?: unknown) => Promise<unknown> {
  return path.split(".").reduce<any>((node, key) => node[key], caller);
}

async function errorOf(promise: Promise<unknown>): Promise<TRPCError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(TRPCError);
  return error as TRPCError;
}

async function seedUser(clerkId: string) {
  return userService.upsertFromClerkProfile({
    clerkId,
    email: `${clerkId}@example.test`,
    firstName: "Test",
    lastName: null,
    imageUrl: null,
  });
}

beforeEach(async () => {
  await truncateAppTables(adminUrl);
  clerk.deleteClerkUser.mockClear();
  setCorsairForTests(null); // tests run without Corsair keys unless a test sets a fake
  setApprovalsForTests(null);
  setAppsForTests(null);
});

describe("router security guards", () => {
  it("has procedures to check", () => {
    expect(procedures.length).toBeGreaterThan(3);
  });

  describe.each([
    ["no token", null],
    ["a forged token", "forged"],
    ["an expired token", "expired"],
    ["an alg:none token", "none"],
  ])("with %s", (_label, kind) => {
    const token = () =>
      kind === null
        ? null
        : signTestSessionToken(
            kind === "forged"
              ? { forged: true }
              : kind === "expired"
                ? { expiresIn: -60 }
                : { algNone: true },
          );

    it.each(procedures.filter(([path]) => !PUBLIC_PREFIXES.some((p) => path.startsWith(p))))(
      "%s → UNAUTHORIZED",
      async (path) => {
        const caller = createCaller(createContextFromToken(token()));
        const error = await errorOf(procedureAt(caller, path)({}));
        expect(error.code).toBe("UNAUTHORIZED");
        expect(error.message).toBe("Please sign in again.");
      },
    );
  });

  it("health stays reachable without a session", async () => {
    const caller = createCaller(createContextFromToken(null));
    await expect(caller.health.getHealth()).resolves.toEqual({ status: "healthy" });
  });

  it("no input schema accepts a user, tenant or owner id", () => {
    const forbidden = /^(user|tenant|owner|clerk|account_?owner)_?id$/i;
    const offenders: string[] = [];
    const walk = (node: unknown, path: string, where: string) => {
      if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${path}[${i}]`, where));
      if (typeof node !== "object" || node === null) return;
      for (const [key, value] of Object.entries(node)) {
        if (key === "properties" && typeof value === "object" && value !== null) {
          for (const prop of Object.keys(value))
            if (forbidden.test(prop)) offenders.push(`${where}: ${prop}`);
        }
        walk(value, `${path}.${key}`, where);
      }
    };
    for (const [path, procedure] of procedures) {
      for (const input of procedure._def.inputs) {
        const schema = z.toJSONSchema(input as z.ZodType, { unrepresentable: "any", io: "input" });
        walk(schema, "", path);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("every procedure is on the REST API with an output schema, except three on purpose", () => {
    // Reviewed in T9.8 (SECURITY §13). The mobile app uses the tRPC client for these.
    const NOT_ON_REST: Record<string, string> = {
      "ai.sendStream": "streams the reply; ai.send is the REST version",
      "realtime.events": "an SSE subscription, not a request and response",
      "search.query": "nested filters can't be a GET query string; tracked in TRACKER",
    };
    const missingMeta: string[] = [];
    const missingOutput: string[] = [];
    for (const [path, procedure] of procedures) {
      const def = procedure._def as {
        type: string;
        meta?: { openapi?: unknown };
        output?: unknown;
      };
      if (!def.meta?.openapi && !(path in NOT_ON_REST)) missingMeta.push(path);
      if (!def.output && def.type !== "subscription" && !(path in NOT_ON_REST))
        missingOutput.push(path);
    }
    expect(missingMeta).toEqual([]);
    expect(missingOutput).toEqual([]);
    for (const path of Object.keys(NOT_ON_REST)) {
      expect(procedures.map(([p]) => p)).toContain(path);
    }
  });

  it("only the health route uses publicProcedure", () => {
    const root = join(__dirname, "routes");
    const files: string[] = [];
    const collect = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) collect(full);
        else if (/\.ts$/.test(name) && !name.endsWith(".test.ts")) files.push(full);
      }
    };
    collect(root);
    const users = files
      .filter((f) => /\bpublicProcedure\b/.test(readFileSync(f, "utf8")))
      .map((f) => relative(root, f));
    expect(users).toEqual([join("health", "route.ts")]);
  });
});

describe("signed-in procedures", () => {
  it("auth.me returns the person behind the token, and only them", async () => {
    const me = await seedUser("user_me");
    await seedUser("user_other");
    const caller = createCaller(
      createContextFromToken(signTestSessionToken({ sub: "user_me", sid: "sess_me" })),
    );
    const result = await caller.auth.me();
    expect(result.sessionId).toBe("sess_me");
    expect(result.user).toMatchObject({
      id: me.userId,
      email: "user_me@example.test",
      role: "user",
    });
  });

  it("auth.revokeSession refuses the current session with a plain message", async () => {
    await seedUser("user_me");
    const caller = createCaller(
      createContextFromToken(signTestSessionToken({ sub: "user_me", sid: "sess_me" })),
    );
    const error = await errorOf(caller.auth.revokeSession({ sessionId: "sess_me" }));
    expect(error.code).toBe("BAD_REQUEST");
    expect(error.message).toBe("To sign out of this device, use Sign out.");
  });

  it("user.deleteAccount needs the exact confirmation words, and says so plainly", async () => {
    await seedUser("user_me");
    const response = await fetchRequestHandler({
      endpoint: "/trpc",
      router: serverRouter,
      req: new Request("http://api.test/trpc/user.deleteAccount", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmation: "delete" }),
      }),
      createContext: () => createContextFromToken(signTestSessionToken({ sub: "user_me" })),
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      error: { message: string; data: Record<string, unknown> };
    };
    expect(body.error.message).toBe(
      "Something in that request isn't right. Check it and try again.",
    );
    expect(body.error.data.stack).toBeUndefined();
    expect(JSON.stringify(body)).not.toMatch(/invalid_value|ZodError/);
    expect(clerk.deleteClerkUser).not.toHaveBeenCalled();
  });

  it("user.deleteAccount deletes the signed-in user only", async () => {
    const me = await seedUser("user_me");
    const other = await seedUser("user_other");
    const caller = createCaller(createContextFromToken(signTestSessionToken({ sub: "user_me" })));
    await expect(
      caller.user.deleteAccount({ confirmation: DELETE_ACCOUNT_CONFIRMATION }),
    ).resolves.toEqual({ ok: true });
    expect(
      await systemDb.select().from(usersTable).where(eq(usersTable.id, me.userId)),
    ).toHaveLength(0);
    expect(
      await systemDb.select().from(usersTable).where(eq(usersTable.id, other.userId)),
    ).toHaveLength(1);
    expect(clerk.deleteClerkUser).toHaveBeenCalledExactlyOnceWith("user_me");
  });

  it("dashboard.summary is the signed-in person's own", async () => {
    await seedUser("user_me");
    await seedUser("user_other");
    const caller = createCaller(createContextFromToken(signTestSessionToken({ sub: "user_me" })));
    const summary = await caller.dashboard.summary();
    expect(summary.greeting.firstName).toBe("Test");
    expect(summary.gmail.connected).toBe(false);
  });

  it("integrations work end to end, and say so plainly when Corsair isn't set up", async () => {
    await seedUser("user_me");
    const caller = createCaller(createContextFromToken(signTestSessionToken({ sub: "user_me" })));

    const off = await caller.integrations.list();
    expect(off.configured).toBe(false);
    const unavailable = await errorOf(caller.integrations.createConnectLink({ provider: "gmail" }));
    expect(unavailable).toMatchObject({
      code: "SERVICE_UNAVAILABLE",
      message: "Connecting apps isn't set up on this server yet.",
    });

    const gateway: CorsairGateway = {
      gmail: createFakeMailbox().gateway,
      calendar: createFakeCalendar().gateway,
      connectionStatus: vi.fn(async () => ({ gmail: "missing_credentials" as const })),
      createConnectLink: vi.fn(async () => ({
        connectUrl: "https://hub.corsair.test/c/1",
        expiresAt: null,
      })),
      disconnect: vi.fn(async () => ({ disconnected: true })),
      accountEmail: vi.fn(async () => null),
      deliveryHandler: vi.fn(),
    };
    setCorsairForTests(gateway);
    await expect(
      caller.integrations.createConnectLink({ provider: "gmail", returnTo: "/app/inbox" }),
    ).resolves.toEqual({ connectUrl: "https://hub.corsair.test/c/1" });
    const refused = await errorOf(
      caller.integrations.createConnectLink({
        provider: "gmail",
        returnTo: "https://evil.example",
      }),
    );
    expect(refused).toMatchObject({
      code: "BAD_REQUEST",
      message: "That return address isn't allowed.",
    });
    // An unknown app is refused by the input schema.
    expect(
      (await errorOf(caller.integrations.createConnectLink({ provider: "trello" } as never))).code,
    ).toBe("BAD_REQUEST");
    await expect(caller.integrations.finishConnect()).resolves.toMatchObject({
      returnTo: "http://localhost:3000/app/inbox",
      provider: "gmail",
      status: "connecting",
    });
    await expect(caller.integrations.disconnect({ provider: "gmail" })).resolves.toEqual({
      ok: true,
    });
    // Every app can be connected since Phase 6.
    await expect(caller.integrations.createConnectLink({ provider: "slack" })).resolves.toEqual({
      connectUrl: "https://hub.corsair.test/c/1",
    });
  });

  it("gmail works end to end and never shows one person another's mail", async () => {
    const me = await seedUser("user_me");
    const other = await seedUser("user_other");
    const asMe = createCaller(createContextFromToken(signTestSessionToken({ sub: "user_me" })));
    const asOther = createCaller(
      createContextFromToken(signTestSessionToken({ sub: "user_other" })),
    );

    // Not connected: an empty list that says so, and a plain error for a thread.
    expect((await asMe.gmail.list({ view: "inbox" })).sync.connected).toBe(false);
    expect(await errorOf(asMe.gmail.thread({ threadId: "t1" }))).toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "Connect Gmail first.",
    });

    const mailbox = createFakeMailbox({ owner: me.userId });
    mailbox.add({
      id: "m1",
      threadId: "t1",
      from: "Asha <asha@example.com>",
      subject: "Contract",
      text: "Please sign",
      receivedAt: new Date(),
      labelIds: ["INBOX", "UNREAD"],
    });
    setCorsairForTests({
      gmail: mailbox.gateway,
      calendar: createFakeCalendar().gateway,
      connectionStatus: vi.fn(async () => ({ gmail: "connected" as const })),
      createConnectLink: vi.fn(),
      disconnect: vi.fn(),
      accountEmail: vi.fn(async () => null),
      deliveryHandler: vi.fn(),
    });
    for (const { userId } of [me, other]) {
      await systemDb
        .insert(connectedAccountsTable)
        .values({ userId, provider: "gmail", status: "connected", backfilledAt: new Date() });
    }
    await gmailService.importMail(me.userId);

    const inbox = await asMe.gmail.list({ view: "inbox" });
    expect(inbox.items.map((c) => [c.threadId, c.subject, c.isUnread])).toEqual([
      ["t1", "Contract", true],
    ]);
    expect((await asMe.gmail.thread({ threadId: "t1" })).messages[0]?.bodyText).toBe("Please sign");
    await expect(asMe.gmail.archive({ threadIds: ["t1"] })).resolves.toEqual({ count: 1 });

    // The other person sees nothing of it and can't act on it.
    expect((await asOther.gmail.list({ view: "archive" })).items).toEqual([]);
    expect((await errorOf(asOther.gmail.thread({ threadId: "t1" }))).code).toBe("NOT_FOUND");
    await expect(asOther.gmail.unarchive({ threadIds: ["t1"] })).resolves.toEqual({ count: 0 });

    // Inputs are bounded.
    expect((await errorOf(asMe.gmail.archive({ threadIds: ["../etc"] }))).code).toBe("BAD_REQUEST");
    expect((await errorOf(asMe.gmail.archive({ threadIds: [] }))).code).toBe("BAD_REQUEST");
  });

  it("writing mail: reply, undo, send, and nothing crosses to another person", async () => {
    const me = await seedUser("user_me");
    const other = await seedUser("user_other");
    const asMe = createCaller(createContextFromToken(signTestSessionToken({ sub: "user_me" })));
    const asOther = createCaller(
      createContextFromToken(signTestSessionToken({ sub: "user_other" })),
    );
    const mailbox = createFakeMailbox({ owner: me.userId });
    mailbox.add({
      id: "m1",
      threadId: "t1",
      from: "Asha <asha@example.com>",
      to: "me@gmail.test",
      subject: "Contract",
      text: "Please sign",
      receivedAt: new Date(),
    });
    setCorsairForTests({
      gmail: mailbox.gateway,
      calendar: createFakeCalendar().gateway,
      connectionStatus: vi.fn(async () => ({ gmail: "connected" as const })),
      createConnectLink: vi.fn(),
      disconnect: vi.fn(),
      accountEmail: vi.fn(async () => null),
      deliveryHandler: vi.fn(),
    });
    for (const { userId } of [me, other]) {
      await systemDb.insert(connectedAccountsTable).values({
        userId,
        provider: "gmail",
        status: "connected",
        accountEmail: "me@gmail.test",
        backfilledAt: new Date(),
      });
    }
    await gmailService.importMail(me.userId);
    const queue = new RecordingQueue({ runsJobs: true });
    setJobQueue(queue);
    const messageId = (await asMe.gmail.thread({ threadId: "t1" })).messages[0]!.id;

    const form = await asMe.gmail.composeContext({ mode: "reply", messageId });
    expect(form).toMatchObject({ subject: "Re: Contract", to: [{ email: "asha@example.com" }] });
    expect((await errorOf(asOther.gmail.composeContext({ mode: "reply", messageId }))).code).toBe(
      "NOT_FOUND",
    );

    // Send, then undo: nothing goes, the draft comes back.
    const first = await asMe.gmail.send({ ...form, draftId: undefined, body: "Signed." });
    expect(first.undoSeconds).toBe(10);
    expect(queue.jobs.at(-1)).toMatchObject({
      name: "gmail-send",
      options: { startAfterSeconds: 10 },
    });
    expect((await errorOf(asOther.gmail.cancelSend({ actionId: first.actionId }))).code).toBe(
      "NOT_FOUND",
    );
    expect(await asMe.gmail.cancelSend({ actionId: first.actionId })).toEqual({
      draftId: first.draftId,
    });
    expect((await asMe.gmail.drafts()).items.map((d) => d.draftId)).toEqual([first.draftId]);
    expect((await asOther.gmail.drafts()).items).toEqual([]);

    // Send for real: the job runs when the window ends.
    const second = await asMe.gmail.send({ ...form, draftId: first.draftId, body: "Signed." });
    expect(await asMe.gmail.sendStatus({ actionId: second.actionId })).toEqual({
      status: "pending",
      message: null,
    });
    await composeService.runScheduledSend(
      me.userId,
      second.actionId,
      new Date(Date.parse(second.sendAt) + 1000),
    );
    expect((await asMe.gmail.sendStatus({ actionId: second.actionId })).status).toBe("done");
    expect(mailbox.gateway.sendDraft).toHaveBeenCalledTimes(1);
    expect(await errorOf(asMe.gmail.cancelSend({ actionId: second.actionId }))).toMatchObject({
      code: "CONFLICT",
      message: "Too late to undo. It's already on its way.",
    });

    // Inputs are bounded and checked.
    expect((await errorOf(asMe.gmail.send({ to: [{ email: "nope" }] }))).code).toBe("BAD_REQUEST");
    expect(await errorOf(asMe.gmail.send({ body: "nobody" }))).toMatchObject({
      code: "BAD_REQUEST",
      message: "Add at least one person to send this to.",
    });
    expect((await errorOf(asMe.gmail.openDraft({ draftId: "../x" }))).code).toBe("BAD_REQUEST");
    expect(await errorOf(asMe.gmail.createLabel({ name: "  " }))).toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("calendar: a week, one event, reload and week/month, and nothing crosses to another person", async () => {
    const me = await seedUser("user_me");
    const other = await seedUser("user_other");
    const asMe = createCaller(createContextFromToken(signTestSessionToken({ sub: "user_me" })));
    const asOther = createCaller(
      createContextFromToken(signTestSessionToken({ sub: "user_other" })),
    );
    const week = { from: "2026-12-21T00:00:00.000Z", to: "2026-12-28T00:00:00.000Z" };

    // Not connected: an empty week that says so.
    expect(await asMe.calendar.range(week)).toEqual({
      events: [],
      sync: { connected: false, importing: false, lastSyncedAt: null },
    });

    const calendar = createFakeCalendar({ owner: me.userId });
    calendar.add(
      timedEvent("e1", "2026-12-23T09:00:00.000Z", 30, {
        summary: "Planning",
        description: "Bring the numbers",
        hangoutLink: "https://meet.google.com/abc-defg-hij",
      }),
    );
    setCorsairForTests({
      gmail: createFakeMailbox().gateway,
      calendar: calendar.gateway,
      connectionStatus: vi.fn(async () => ({ googlecalendar: "connected" as const })),
      createConnectLink: vi.fn(),
      disconnect: vi.fn(),
      accountEmail: vi.fn(async () => null),
      deliveryHandler: vi.fn(),
    });
    for (const { userId } of [me, other]) {
      await systemDb.insert(connectedAccountsTable).values({
        userId,
        provider: "google_calendar",
        status: "connected",
        backfilledAt: new Date(),
      });
    }

    expect(await asMe.calendar.sync(week)).toMatchObject({ changed: 1, importStarted: false });
    const { events } = await asMe.calendar.range(week);
    expect(events.map((e) => [e.title, e.meetUrl])).toEqual([
      ["Planning", "https://meet.google.com/abc-defg-hij"],
    ]);
    expect((await asMe.calendar.event({ id: events[0]!.id })).description).toBe(
      "Bring the numbers",
    );

    // The other person sees none of it, even by id, and reloading theirs changes nothing of mine.
    expect((await asOther.calendar.range(week)).events).toEqual([]);
    expect(await errorOf(asOther.calendar.event({ id: events[0]!.id }))).toMatchObject({
      code: "NOT_FOUND",
      message: "That event isn't in your calendar any more.",
    });
    await asOther.calendar.sync(week);
    expect((await asMe.calendar.range(week)).events).toHaveLength(1);

    // A range that is too long is refused before anything runs.
    expect(
      await errorOf(asMe.calendar.range({ from: week.from, to: "2027-06-01T00:00:00.000Z" })),
    ).toMatchObject({ code: "BAD_REQUEST" });

    // Week or month is remembered per person.
    expect(await asMe.calendar.preferences()).toEqual({ view: "week", weekStartsOn: 1 });
    await asMe.calendar.setView({ view: "month" });
    expect((await asMe.calendar.preferences()).view).toBe("month");
    expect((await asOther.calendar.preferences()).view).toBe("week");

    // Create, change and delete; the other person can't touch it.
    const created = await asMe.calendar.createEvent({
      title: "Retro",
      startAt: "2026-12-23T11:00:00.000Z",
      endAt: "2026-12-23T11:30:00.000Z",
      timeZone: "UTC",
      guests: ["sam@example.com"],
      meet: true,
    });
    expect(created).toMatchObject({ invited: 1, event: { title: "Retro" } });
    expect(created.event.meetUrl).toMatch(/^https:\/\/meet\.google\.com\//);
    const changed = await asMe.calendar.updateEvent({
      id: created.event.id,
      fields: {
        title: "Retro (longer)",
        startAt: "2026-12-23T11:00:00.000Z",
        endAt: "2026-12-23T12:00:00.000Z",
        timeZone: "UTC",
        guests: ["sam@example.com"],
        meet: true,
      },
    });
    expect(changed.before.title).toBe("Retro");
    expect(await errorOf(asOther.calendar.deleteEvent({ id: created.event.id }))).toMatchObject({
      code: "NOT_FOUND",
    });
    expect(
      await errorOf(
        asMe.calendar.createEvent({
          title: "Backwards",
          startAt: "2026-12-23T12:00:00.000Z",
          endAt: "2026-12-23T11:00:00.000Z",
          timeZone: "UTC",
        }),
      ),
    ).toMatchObject({ code: "BAD_REQUEST" });
    // Over HTTP the person reads the schema's own words, not Zod's.
    const formatted = serverRouter._def._config.errorFormatter({
      shape: { message: "raw", code: -32600, data: { code: "BAD_REQUEST", httpStatus: 400 } },
      error: await errorOf(
        asMe.calendar.createEvent({
          title: "Backwards",
          startAt: "2026-12-23T12:00:00.000Z",
          endAt: "2026-12-23T11:00:00.000Z",
          timeZone: "UTC",
        }),
      ),
    } as never) as { message: string };
    expect(formatted.message).toBe("The event must end after it starts.");
    const deleted = await asMe.calendar.deleteEvent({ id: created.event.id, timeZone: "UTC" });
    expect(deleted).toMatchObject({
      notified: 1,
      deleted: { title: "Retro (longer)", meet: true },
    });
    expect((await asMe.calendar.range(week)).events.map((e) => e.title)).toEqual(["Planning"]);
  });

  it("ai keys: check, save, model, remove; the key never comes back; nothing crosses", async () => {
    await seedUser("user_me");
    await seedUser("user_other");
    const asMe = createCaller(createContextFromToken(signTestSessionToken({ sub: "user_me" })));
    const asOther = createCaller(
      createContextFromToken(signTestSessionToken({ sub: "user_other" })),
    );
    const KEY = "sk-proj-routerkey0123456789LAST";
    const provider = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get("authorization");
      return auth === `Bearer ${KEY}`
        ? Response.json({ data: [] })
        : new Response("{}", { status: 401 });
    });
    vi.stubGlobal("fetch", provider);
    try {
      const before = await asMe.ai.providers();
      expect(before.providers.map((p) => [p.id, p.locked, p.key])).toEqual([
        ["openai", false, null],
        ["gemini", true, null],
        ["anthropic", true, null],
      ]);
      expect(before.status.reason).toBe("add_key");

      expect(await asMe.ai.checkKey({ provider: "openai", key: KEY })).toEqual({ ok: true });
      const wrong = await errorOf(
        asMe.ai.checkKey({ provider: "openai", key: "sk-proj-wrongkey0123456789abcd" }),
      );
      expect([wrong.code, wrong.message]).toEqual([
        "BAD_REQUEST",
        "That key didn't work. Check you copied all of it.",
      ]);
      const locked = await errorOf(
        asMe.ai.checkKey({ provider: "gemini", key: "AIzaSyD-0123456789abcdefghijk" }),
      );
      expect([locked.code, locked.message]).toEqual([
        "FORBIDDEN",
        "Google Gemini keys are available on Pro.",
      ]);
      const short = await errorOf(asMe.ai.checkKey({ provider: "openai", key: "sk-1" }));
      expect(short.code).toBe("BAD_REQUEST");

      const saved = await asMe.ai.saveKey({ provider: "openai", key: KEY });
      expect(saved).toMatchObject({ last4: "LAST", model: "gpt-6-luna" });
      expect(await asMe.ai.setModel({ provider: "openai", model: "gpt-6-sol" })).toMatchObject({
        model: "gpt-6-sol",
      });
      const page = await asMe.ai.providers();
      expect(page.status).toMatchObject({ available: true, source: "own", model: "gpt-6-sol" });
      expect(JSON.stringify([saved, page])).not.toContain(KEY);

      // Another person sees no key and can't remove mine.
      expect((await asOther.ai.providers()).providers.every((p) => p.key === null)).toBe(true);
      expect(await asOther.ai.removeKey({ provider: "openai" })).toEqual({ removed: false });
      expect(await asMe.ai.removeKey({ provider: "openai" })).toEqual({ removed: true });
      expect((await asMe.ai.providers()).providers[0]?.key).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("assistant: preview, approve, priority, and nothing crosses to another person", async () => {
    const me = await seedUser("user_me");
    await seedUser("user_other");
    const asMe = createCaller(createContextFromToken(signTestSessionToken({ sub: "user_me" })));
    const asOther = createCaller(
      createContextFromToken(signTestSessionToken({ sub: "user_other" })),
    );
    const approvals = createFakeApprovals();
    const mailbox = createFakeMailbox({ owner: me.userId, approvals });
    setCorsairForTests({
      gmail: mailbox.gateway,
      calendar: createFakeCalendar({ owner: me.userId, approvals }).gateway,
      connectionStatus: vi.fn(async () => ({ gmail: "connected" as const })),
      createConnectLink: vi.fn(),
      disconnect: vi.fn(),
      accountEmail: vi.fn(async () => "me@gmail.test"),
      deliveryHandler: vi.fn(),
    });
    setApprovalsForTests(approvals.gateway);
    const [account] = await systemDb
      .insert(connectedAccountsTable)
      .values({
        userId: me.userId,
        provider: "gmail",
        status: "connected",
        accountEmail: "me@gmail.test",
        backfilledAt: new Date(),
      })
      .returning();
    await systemDb.insert(emailsTable).values({
      userId: me.userId,
      connectedAccountId: account!.id,
      externalId: "m_plan",
      threadId: "t_plan",
      fromEmail: "sam@example.com",
      subject: "Plan",
      labelIds: ["INBOX"],
      receivedAt: new Date(),
    });

    // OpenAI, scripted: the key check, then two assistant steps.
    const KEY = "sk-proj-routerkey0123456789LAST";
    const steps = [
      {
        kind: "tool",
        reply: "",
        tool: "draft_email",
        args_json: JSON.stringify({
          to: ["sam@example.com"],
          subject: "Agenda",
          body: "1. Budget",
        }),
      },
      { kind: "answer", reply: "Here's the email to check.", tool: null, args_json: null },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith("/responses")
          ? Response.json({
              output: [
                {
                  type: "message",
                  content: [{ type: "output_text", text: JSON.stringify(steps.shift()) }],
                },
              ],
            })
          : Response.json({ data: [] }),
      ),
    );
    try {
      // No AI yet: the person's message is kept and the reply says what to do.
      const noAi = await asMe.ai.send({ text: "Email Sam the agenda" });
      expect(noAi.messages.at(-1)?.content).toBe(
        "Add your own AI key, or upgrade to Pro, to use the assistant.",
      );

      await asMe.ai.saveKey({ provider: "openai", key: KEY });
      const out = await asMe.ai.send({ sessionId: noAi.sessionId, text: "Email Sam the agenda" });
      const card = out.messages.find((m) => m.role === "action")!;
      expect(card).toMatchObject({
        actionStatus: "pending",
        action: { kind: "email", to: ["sam@example.com"], subject: "Agenda", unfamiliar: [] },
      });
      expect(JSON.stringify(out)).not.toMatch(/draftId|permission/i);

      // Someone else can't see or decide on it.
      expect((await errorOf(asOther.ai.session({ id: out.sessionId }))).code).toBe("NOT_FOUND");
      expect((await errorOf(asOther.ai.approveAction({ messageId: card.id }))).code).toBe(
        "NOT_FOUND",
      );
      expect((await asOther.ai.sessions()).items).toEqual([]);

      const approved = await asMe.ai.approveAction({ messageId: card.id });
      expect(approved.message).toMatchObject({
        actionStatus: "done",
        content: "Sent to sam@example.com.",
      });
      const again = await errorOf(asMe.ai.approveAction({ messageId: card.id }));
      expect([again.code, again.message]).toEqual(["CONFLICT", "This was already handled."]);
      expect((await asMe.ai.recentActions()).items[0]?.summary).toMatch(/^Sent “Agenda”/);

      // Too long a message says so plainly (as the formatter sends it over HTTP).
      const long = await errorOf(asMe.ai.send({ text: "x".repeat(4_001) }));
      expect(long.code).toBe("BAD_REQUEST");
      const formatted = serverRouter._def._config.errorFormatter({
        shape: { message: "raw", code: -32600, data: { code: "BAD_REQUEST", httpStatus: 400 } },
        error: long,
      } as never) as { message: string };
      expect(formatted.message).toBe("That message is too long. Shorten it and try again.");

      // Your own priority for a conversation, and only yours.
      expect(await asMe.gmail.setPriority({ threadId: "t_plan", level: "urgent" })).toEqual({
        level: "urgent",
        count: 1,
      });
      expect(
        (await errorOf(asOther.gmail.setPriority({ threadId: "t_plan", level: "low" }))).code,
      ).toBe("NOT_FOUND");

      expect(await asMe.ai.deleteSession({ id: out.sessionId })).toEqual({ deleted: true });
      expect((await asMe.ai.sessions()).items).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("apps: reads and writes for the signed-in person only, once the app is connected", async () => {
    const me = await seedUser("user_me");
    await seedUser("user_other");
    const asMe = createCaller(createContextFromToken(signTestSessionToken({ sub: "user_me" })));
    const asOther = createCaller(
      createContextFromToken(signTestSessionToken({ sub: "user_other" })),
    );
    const fake = createFakeApps({
      "slack.channels.list": () => ({ ok: true, channels: [{ id: "C0123456", name: "general" }] }),
      "slack.messages.post": () => ({ ok: true, ts: "1.2" }),
      "github.issues.create": () => ({
        number: 5,
        htmlUrl: "https://github.com/acme/app/issues/5",
      }),
    });
    setAppsForTests(fake.gateway);
    await systemDb.insert(connectedAccountsTable).values([
      { userId: me.userId, provider: "slack", status: "connected" },
      { userId: me.userId, provider: "github", status: "connected" },
    ]);

    expect((await asMe.slack.channels()).items.map((c) => c.name)).toEqual(["general"]);
    expect(await asMe.slack.post({ channel: "C0123456", text: "Hello" })).toEqual({ ts: "1.2" });
    expect(await asMe.github.createIssue({ repo: "acme/app", title: "Bug" })).toMatchObject({
      number: 5,
    });
    expect(fake.calls.every((c) => c.tenant === me.userId)).toBe(true);

    const notConnected = await errorOf(asOther.slack.channels());
    expect([notConnected.code, notConnected.message]).toEqual([
      "PRECONDITION_FAILED",
      "Connect Slack first.",
    ]);
    expect((await errorOf(asMe.jira.mine())).message).toBe("Connect Jira first.");
    expect(fake.calls).toHaveLength(3);

    const badRepo = await errorOf(asMe.github.createIssue({ repo: "not a repo", title: "x" }));
    expect(badRepo.code).toBe("BAD_REQUEST");
  });

  it("phase 7: history, settings, feature requests and billing are per person; status is admin-only", async () => {
    const me = await seedUser("user_me");
    await seedUser("user_other");
    const [admin] = await systemDb
      .insert(usersTable)
      .values({ clerkId: "user_admin", email: "admin@example.test", role: "admin" })
      .returning({ id: usersTable.id });
    await systemDb.insert(userSettingsTable).values({ userId: admin!.id });
    const asMe = createCaller(createContextFromToken(signTestSessionToken({ sub: "user_me" })));
    const asOther = createCaller(
      createContextFromToken(signTestSessionToken({ sub: "user_other" })),
    );
    const asAdmin = createCaller(
      createContextFromToken(signTestSessionToken({ sub: "user_admin" })),
    );

    // Settings: saved, recorded, and the entry is mine alone.
    await expect(asMe.settings.update({ theme: "dark" })).resolves.toMatchObject({ theme: "dark" });
    const mine = await asMe.history.list({});
    expect(mine.items.map((i) => i.summary)).toEqual(["Changed settings: theme"]);
    expect((await asOther.history.list({})).items).toEqual([]);
    const undoOther = await errorOf(asOther.history.undo({ id: mine.items[0]!.id }));
    expect(undoOther.code).toBe("NOT_FOUND");
    await expect(asMe.history.undo({ id: mine.items[0]!.id })).resolves.toEqual({
      message: "Undone: Changed settings: theme",
    });
    expect((await asMe.settings.get()).theme).toBe("system");
    const [stats] = [await asMe.history.stats({ days: 7 })];
    expect(stats.days).toHaveLength(7);
    const badRange = await errorOf(asMe.history.list({ from: "2026-12-20", to: "2026-12-01" }));
    expect(badRange.code).toBe("BAD_REQUEST");
    expect(badRange.message).toContain("The start date must be on or before the end date.");
    expect((await errorOf(asMe.settings.update({ undoSendSeconds: 7 }))).message).toContain(
      "Pick 0, 5, 10, 20 or 30 seconds.",
    );

    // Feature requests: shared and voted on; only an admin changes status.
    const idea = await asMe.featureRequests.create({ title: "Dark mode" });
    await asOther.featureRequests.vote({ id: idea.id, on: true });
    expect((await asOther.featureRequests.list({})).items[0]).toMatchObject({
      votes: 1,
      voted: true,
      author: "Test",
    });
    expect(
      (await errorOf(asMe.featureRequests.setStatus({ id: idea.id, status: "done" }))).code,
    ).toBe("FORBIDDEN");
    await expect(
      asAdmin.featureRequests.setStatus({ id: idea.id, status: "planned" }),
    ).resolves.toEqual({ ok: true });
    expect((await asMe.featureRequests.list({})).items[0]!.status).toBe("planned");

    // Billing without keys: the page says so, and Upgrade is refused plainly.
    expect(await asMe.billing.overview()).toMatchObject({ plan: "free", configured: false });
    const upgrade = await errorOf(asMe.billing.startCheckout());
    expect(upgrade.code).toBe("SERVICE_UNAVAILABLE");
    expect(
      (
        await errorOf(
          asMe.billing.confirmCheckout({
            paymentId: "pay_1",
            subscriptionId: "sub_1",
            signature: "zz",
          }),
        )
      ).code,
    ).toBe("BAD_REQUEST");

    // ⌘J overview: nothing connected yet, so empty groups.
    expect(await asMe.dashboard.overview({ query: "budget" })).toEqual({
      missedMail: [],
      incoming: [],
      upcoming: [],
      missedMeetings: [],
    });
    expect(
      await systemDb.select().from(historyLogTable).where(eq(historyLogTable.userId, me.userId)),
    ).toHaveLength(3); // the change, its undo, the suggestion
  });

  it("the live stream refuses forged, expired and oversized tokens (SECURITY §8b)", async () => {
    for (const token of [
      signTestSessionToken({ sub: "user_me", forged: true }),
      signTestSessionToken({ sub: "user_me", expiresIn: -120 }),
      "x".repeat(9_000),
    ]) {
      const ctx = await createContext({
        req: { headers: {} },
        info: { connectionParams: { token } },
      });
      await expect(ctx.getAuth()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      await expect(createCaller(ctx).realtime.events()).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    }
  });

  it("phase 8: live events reach only their person; search, reconcile and streamed sends work", async () => {
    const me = await seedUser("user_me");
    const other = await seedUser("user_other");
    const asMe = createCaller(createContextFromToken(signTestSessionToken({ sub: "user_me" })));
    const hub = new MemoryHub();
    setRealtime(hub);

    const controller = new AbortController();
    const stream = (
      await (
        asMe.realtime.events as unknown as (
          input: undefined,
          opts: { signal: AbortSignal },
        ) => Promise<AsyncIterable<{ topic: string }>>
      )(undefined, { signal: controller.signal })
    )[Symbol.asyncIterator]();
    const first = stream.next();
    await new Promise((r) => setTimeout(r, 20));
    await hub.publish(other.userId, "calendar");
    await hub.publish(me.userId, "mail");
    expect((await first).value).toEqual({ topic: "mail" });
    controller.abort();
    await stream.return?.();

    // The context also accepts the token from connection params (EventSource can't send headers).
    const viaParams = createCaller(
      await createContext({
        req: { headers: {} },
        info: { connectionParams: { token: signTestSessionToken({ sub: "user_me" }) } },
      }),
    );
    await expect(viaParams.auth.me()).resolves.toMatchObject({ user: { id: me.userId } });

    setJobQueue(new RecordingQueue());
    expect(await asMe.realtime.reconcile()).toEqual({ queued: true });
    expect(await asMe.realtime.reconcile()).toEqual({ queued: false });

    const found = await asMe.search.query({ text: "anything" });
    expect(found).toMatchObject({ results: [] });
    expect((await errorOf(asMe.search.query({}))).code).toBe("BAD_REQUEST");

    // No AI set up: the stream still ends with the saved messages and a plain reason.
    const events: { type: string }[] = [];
    for await (const event of (await asMe.ai.sendStream({ text: "Hello" })) as AsyncIterable<{
      type: string;
    }>) {
      events.push(event);
    }
    expect(events.at(-1)).toMatchObject({ type: "done" });
    expect((events.at(-1) as unknown as { messages: unknown[] }).messages).toHaveLength(2);
  });

  it("user.syncTimeZone stores the browser zone and rejects nonsense", async () => {
    await seedUser("user_me");
    const caller = createCaller(createContextFromToken(signTestSessionToken({ sub: "user_me" })));
    await expect(caller.user.syncTimeZone({ timeZone: "Asia/Kolkata" })).resolves.toEqual({
      timeZone: "Asia/Kolkata",
      changed: true,
    });
    expect((await caller.dashboard.summary()).timeZone).toBe("Asia/Kolkata");
    const error = await errorOf(caller.user.syncTimeZone({ timeZone: "Nowhere/Land" }));
    expect(error.code).toBe("BAD_REQUEST");
  });

  it("user.touch records last-seen", async () => {
    const me = await seedUser("user_me");
    const caller = createCaller(createContextFromToken(signTestSessionToken({ sub: "user_me" })));
    await caller.user.touch();
    const [row] = await systemDb.select().from(usersTable).where(eq(usersTable.id, me.userId));
    expect(row?.lastSeenAt).toBeInstanceOf(Date);
  });

  it("an unexpected failure reaches the client as a generic message", async () => {
    // A token for a Clerk user we have never seen: fetching it fails (mocked).
    const response = await fetchRequestHandler({
      endpoint: "/trpc",
      router: serverRouter,
      req: new Request("http://api.test/trpc/auth.me"),
      createContext: () => createContextFromToken(signTestSessionToken({ sub: "user_ghost" })),
      onError: () => undefined,
    });
    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: { message: string } };
    expect(body.error.message).toBe("Something went wrong on our side. Try again.");
    expect(JSON.stringify(body)).not.toContain("seed users");
  });
});
