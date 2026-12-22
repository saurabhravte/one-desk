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
import { usersTable } from "@repo/database/schema";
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

import { setCorsairForTests, type CorsairGateway } from "@repo/services/clients/corsair";
import { createFakeMailbox } from "@repo/services/fake-corsair";
import { RecordingQueue, setJobQueue } from "@repo/services/utils/jobs";
import { connectedAccountsTable } from "@repo/database/schema";
import { composeService, gmailService } from "./services";
import { createContextFromToken, serverRouter } from "./index";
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
    // Apps that can't be connected yet are refused by the input schema.
    expect(
      (await errorOf(caller.integrations.createConnectLink({ provider: "slack" } as never))).code,
    ).toBe("BAD_REQUEST");
    await expect(caller.integrations.finishConnect()).resolves.toMatchObject({
      returnTo: "http://localhost:3000/app/inbox",
      provider: "gmail",
      status: "connecting",
    });
    await expect(caller.integrations.disconnect({ provider: "gmail" })).resolves.toEqual({
      ok: true,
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