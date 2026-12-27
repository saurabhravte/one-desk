/**
 * GmailService (T3.1, T3.2 part, T2.6) against the test database and an in-memory
 * Gmail: the import, quick sync, conversation list, thread view and every quick
 * action, with Gmail changed first and the projection + history after.
 */
import { and, eq, systemDb } from "@repo/database";
import {
  connectedAccountsTable,
  emailPriorityTable,
  emailsTable,
  historyLogTable,
} from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { beforeEach, describe, expect, it } from "vitest";
import type { CorsairGateway } from "../clients/corsair";
import DashboardService from "../dashboard";
import { createFakeCalendar, createFakeMailbox, type FakeMessage } from "../fake-corsair";
import HistoryService from "../history";
import IntegrationsService from "../integrations";
import UserService from "../user";
import { RecordingQueue, setJobQueue } from "../utils/jobs";
import GmailService, { IMPORT_MAX_MESSAGES, decodeCursor, encodeCursor } from "./index";
import { listOutputSchema, threadSchema } from "./model";

const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services").admin;
const users = new UserService();
const NOW = new Date("2026-12-14T10:00:00Z");
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);
const daysAgo = (d: number) => minutesAgo(d * 24 * 60);

let mailbox: ReturnType<typeof createFakeMailbox>;
let queue: RecordingQueue;
let gmail: GmailService;
let integrations: IntegrationsService;

function gateway(): CorsairGateway {
  return {
    gmail: mailbox.gateway,
    calendar: createFakeCalendar().gateway,
    connectionStatus: async () => ({ gmail: "connected", googlecalendar: "missing_credentials" }),
    createConnectLink: async () => ({ connectUrl: "https://hub.test/x", expiresAt: null }),
    disconnect: async () => ({ disconnected: true }),
    accountEmail: async () => "priya@gmail.test",
    deliveryHandler: () => (() => undefined) as never,
  };
}

async function seedUser(clerkId = "user_priya") {
  const { userId } = await users.upsertFromClerkProfile({
    clerkId,
    email: `${clerkId}@example.test`,
    firstName: "Priya",
    lastName: null,
    imageUrl: null,
  });
  return userId;
}

async function connectGmail(userId: string, backfilled = true) {
  await systemDb.insert(connectedAccountsTable).values({
    userId,
    provider: "gmail",
    status: "connected",
    connectedAt: daysAgo(1),
    ...(backfilled ? { backfilledAt: daysAgo(1) } : {}),
  });
}

const msg = (id: string, minutes: number, extra: Partial<FakeMessage> = {}): FakeMessage => ({
  id,
  from: "Asha Rao <asha@example.com>",
  to: "priya@example.com",
  subject: `Subject ${id}`,
  text: `Body of ${id}`,
  receivedAt: minutesAgo(minutes),
  labelIds: ["INBOX"],
  ...extra,
});

async function rows(userId: string) {
  return systemDb.select().from(emailsTable).where(eq(emailsTable.userId, userId));
}
async function row(userId: string, externalId: string) {
  const [r] = await systemDb
    .select()
    .from(emailsTable)
    .where(and(eq(emailsTable.userId, userId), eq(emailsTable.externalId, externalId)));
  return r;
}
async function historyOf(userId: string) {
  return systemDb
    .select({
      action: historyLogTable.action,
      summary: historyLogTable.summary,
      undoable: historyLogTable.undoable,
    })
    .from(historyLogTable)
    .where(eq(historyLogTable.userId, userId))
    .orderBy(historyLogTable.createdAt);
}

beforeEach(async () => {
  await truncateAppTables(adminUrl);
  mailbox = createFakeMailbox();
  queue = new RecordingQueue();
  setJobQueue(queue);
  const history = new HistoryService();
  integrations = new IntegrationsService(history, gateway);
  gmail = new GmailService(history, integrations, gateway);
});

describe("first import (T2.6)", () => {
  it("imports the last 90 days as headers, skipping drafts and older mail", async () => {
    const userId = await seedUser();
    await connectGmail(userId, false);
    mailbox.add(
      msg("m1", 5, { labelIds: ["INBOX", "UNREAD"] }),
      msg("m2", 60 * 24 * 30),
      msg("draft", 10, { labelIds: ["DRAFT"] }),
      msg("old", 60 * 24 * 120),
    );
    expect(await gmail.importMail(userId, NOW)).toEqual({ imported: 2 });
    const saved = await rows(userId);
    expect(saved.map((r) => r.externalId).sort()).toEqual(["m1", "m2"]);
    expect(saved.every((r) => r.bodyText === null)).toBe(true); // bodies load on open
    expect((await row(userId, "m1"))?.isUnread).toBe(true);
    expect(
      mailbox.gateway.getMessage.mock.calls.every(([, , format]) => format === "metadata"),
    ).toBe(true);

    const [account] = await systemDb.select().from(connectedAccountsTable);
    expect(account?.backfilledAt?.toISOString()).toBe(NOW.toISOString());

    // Running it again fetches nothing new.
    mailbox.gateway.getMessage.mockClear();
    expect(await gmail.importMail(userId, NOW)).toEqual({ imported: 0 });
    expect(mailbox.gateway.getMessage).not.toHaveBeenCalled();
  });

  it(`stops at ${IMPORT_MAX_MESSAGES} messages`, async () => {
    const userId = await seedUser();
    await connectGmail(userId, false);
    mailbox.add(...Array.from({ length: IMPORT_MAX_MESSAGES + 30 }, (_, i) => msg(`m${i}`, i + 1)));
    expect((await gmail.importMail(userId, NOW)).imported).toBe(IMPORT_MAX_MESSAGES);
  }, 60_000);

  it("is started when Gmail becomes connected, once per person", async () => {
    const userId = await seedUser();
    await integrations.overview(userId);
    expect(queue.jobs).toEqual([
      {
        name: "gmail-import",
        data: { userId },
        options: { singletonKey: `gmail-import:${userId}` },
      },
    ]);
    await integrations.overview(userId);
    expect(queue.jobs).toHaveLength(1);
  });

  it("does nothing when Gmail isn't connected", async () => {
    const userId = await seedUser();
    expect(await gmail.importMail(userId, NOW)).toEqual({ imported: 0 });
    expect(mailbox.gateway.listMessageIds).not.toHaveBeenCalled();
  });
});

describe("quick sync", () => {
  it("fetches what arrived since the last sync and catches changes made in Gmail", async () => {
    const userId = await seedUser();
    await connectGmail(userId);
    mailbox.add(msg("a", 30, { labelIds: ["INBOX", "UNREAD"] }), msg("b", 20));
    await gmail.importMail(userId, minutesAgo(10));

    // Meanwhile, in Gmail: a new message, "a" read and archived, "b" marked unread.
    mailbox.add(msg("c", 2, { labelIds: ["INBOX", "UNREAD"] }));
    mailbox.get("a")!.labelIds = [];
    mailbox.get("b")!.labelIds = ["INBOX", "UNREAD"];

    const result = await gmail.sync(userId, NOW);
    expect(result.importStarted).toBe(false);
    expect(result.changed).toBeGreaterThanOrEqual(3);
    expect(await row(userId, "c")).toMatchObject({ isUnread: true, isArchived: false });
    expect(await row(userId, "a")).toMatchObject({ isArchived: true, isUnread: false });
    expect((await row(userId, "b"))?.isUnread).toBe(true);
    expect(result.sync.lastSyncedAt).toBe(NOW.toISOString());
  });

  it("is throttled to once a minute unless forced", async () => {
    const userId = await seedUser();
    await connectGmail(userId);
    await gmail.sync(userId, NOW);
    mailbox.gateway.listMessageIds.mockClear();
    await gmail.sync(userId, new Date(NOW.getTime() + 30_000));
    expect(mailbox.gateway.listMessageIds).not.toHaveBeenCalled();
    await gmail.sync(userId, new Date(NOW.getTime() + 30_000), true);
    expect(mailbox.gateway.listMessageIds).toHaveBeenCalled();
  });

  it("starts the import when it never finished, and fills the newest mail meanwhile", async () => {
    const userId = await seedUser();
    await connectGmail(userId, false);
    mailbox.add(msg("new", 5));
    const result = await gmail.sync(userId, NOW);
    expect(result).toMatchObject({ importStarted: true, sync: { importing: true } });
    // The import, then sorting the new mail by priority (T5.2), once per person.
    expect(queue.jobs.map((j) => [j.name, j.options.singletonKey])).toEqual([
      ["gmail-import", `gmail-import:${userId}`],
      ["classify-mail", `classify-mail:${userId}`],
    ]);
    expect(await row(userId, "new")).toBeTruthy();
  });
});

describe("the conversation list", () => {
  async function seeded() {
    const userId = await seedUser();
    await connectGmail(userId);
    mailbox.add(
      msg("t1-a", 50, { threadId: "t1", labelIds: ["INBOX", "UNREAD"] }),
      msg("t1-b", 10, { threadId: "t1", subject: "Re: Subject t1", labelIds: ["INBOX"] }),
      msg("t2", 20, {
        labelIds: ["INBOX", "STARRED"],
        attachments: [{ filename: "a.pdf", mimeType: "application/pdf", size: 5 }],
      }),
      msg("t3", 30, { labelIds: ["Label_1"] }), // archived
      msg("t4", 40, { labelIds: ["SENT"] }),
      msg("t5", 60, { labelIds: ["TRASH"] }),
    );
    await gmail.importMail(userId, NOW);
    // trash isn't listed by Gmail by default; save it directly
    const [account] = await systemDb.select().from(connectedAccountsTable);
    await systemDb.insert(emailsTable).values({
      userId,
      connectedAccountId: account!.id,
      externalId: "t5",
      threadId: "t5",
      subject: "Trashed",
      labelIds: ["TRASH"],
      isTrashed: true,
      isArchived: true,
      receivedAt: minutesAgo(60),
    });
    return userId;
  }

  it("groups messages into conversations, newest first", async () => {
    const userId = await seeded();
    const out = listOutputSchema.parse(await gmail.list(userId, { view: "inbox" }));
    expect(out.items.map((c) => c.threadId)).toEqual(["t1", "t2"]);
    expect(out.items[0]).toMatchObject({
      subject: "Re: Subject t1",
      messageCount: 2,
      isUnread: true,
      priority: null,
    });
    expect(out.items[1]).toMatchObject({ isStarred: true, hasAttachments: true });
    expect(out.sync).toEqual({
      connected: true,
      importing: false,
      lastSyncedAt: NOW.toISOString(),
    });
  });

  it.each([
    ["unread", ["t1"]],
    ["starred", ["t2"]],
    ["sent", ["t4"]],
    ["archive", ["t3"]],
    ["trash", ["t5"]],
    ["urgent", []],
  ] as const)("view %s", async (view, threads) => {
    const userId = await seeded();
    expect((await gmail.list(userId, { view })).items.map((c) => c.threadId)).toEqual(threads);
  });

  it("filters by label and shows priority once classified", async () => {
    const userId = await seeded();
    expect((await gmail.list(userId, { view: "archive", label: "Label_1" })).items).toHaveLength(1);
    const t2 = await row(userId, "t2");
    await systemDb
      .insert(emailPriorityTable)
      .values({ emailId: t2!.id, userId, level: "urgent", source: "ai" });
    const urgent = await gmail.list(userId, { view: "urgent" });
    expect(urgent.items.map((c) => [c.threadId, c.priority])).toEqual([["t2", "urgent"]]);
  });

  it("pages with a stable cursor", async () => {
    const userId = await seedUser();
    await connectGmail(userId);
    mailbox.add(...Array.from({ length: 7 }, (_, i) => msg(`p${i}`, i + 1)));
    await gmail.importMail(userId, NOW);
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await gmail.list(userId, {
        view: "inbox",
        limit: 3,
        ...(cursor ? { cursor } : {}),
      });
      seen.push(...page.items.map((c) => c.threadId));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual(["p0", "p1", "p2", "p3", "p4", "p5", "p6"]);
  });

  it("treats a bad cursor as the first page", async () => {
    expect(decodeCursor("not-a-cursor")).toBeNull();
    expect(decodeCursor(encodeCursor(NOW, "8f1d6c2e-0000-4000-8000-000000000001"))).toEqual({
      receivedAt: NOW,
      id: "8f1d6c2e-0000-4000-8000-000000000001",
    });
  });
});

describe("the thread view", () => {
  it("loads bodies and attachments from Gmail and saves the bodies", async () => {
    const userId = await seedUser();
    await connectGmail(userId);
    mailbox.add(
      msg("a", 30, { threadId: "t", html: "<p>Hello <b>Priya</b></p>", text: "" }),
      msg("b", 10, {
        threadId: "t",
        from: "Sam <sam@example.com>",
        text: "Thanks!",
        attachments: [{ filename: "notes.txt", mimeType: "text/plain", size: 12 }],
      }),
    );
    await gmail.importMail(userId, NOW);
    const thread = threadSchema.parse(await gmail.thread(userId, "t"));
    expect(thread.offline).toBe(false);
    expect(thread.messages.map((m) => m.bodyText)).toEqual(["Hello Priya", "Thanks!"]);
    expect(thread.messages[1]?.attachments).toEqual([
      { partId: "1", filename: "notes.txt", mimeType: "text/plain", size: 12 },
    ]);
    expect((await row(userId, "a"))?.bodyText).toBe("Hello Priya");
  });

  it("shows the saved copy when Gmail can't be reached", async () => {
    const userId = await seedUser();
    await connectGmail(userId);
    mailbox.add(msg("a", 30, { threadId: "t" }));
    await gmail.importMail(userId, NOW);
    mailbox.gateway.getThread.mockRejectedValueOnce(new Error("ETIMEDOUT"));
    const thread = await gmail.thread(userId, "t");
    expect(thread.offline).toBe(true);
    expect(thread.messages[0]?.bodyText).toBe("Body of a"); // snippet until opened once
  });

  it("says plainly when the conversation is gone or Gmail isn't connected", async () => {
    const userId = await seedUser();
    await expect(gmail.thread(userId, "t")).rejects.toMatchObject({
      userMessage: "Connect Gmail first.",
    });
    await connectGmail(userId);
    await expect(gmail.thread(userId, "missing")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("quick actions", () => {
  async function inbox() {
    const userId = await seedUser();
    await connectGmail(userId);
    mailbox.add(
      msg("a1", 30, { threadId: "ta", labelIds: ["INBOX", "UNREAD"] }),
      msg("a2", 20, { threadId: "ta", labelIds: ["INBOX", "UNREAD"] }),
      msg("b1", 10, { threadId: "tb" }),
    );
    await gmail.importMail(userId, NOW);
    return userId;
  }

  it("archives in Gmail, then updates the inbox and history together", async () => {
    const userId = await inbox();
    expect(await gmail.archive(userId, ["ta"])).toEqual({ count: 1 });
    expect(mailbox.gateway.modifyMessages).toHaveBeenCalledWith(
      userId,
      expect.arrayContaining(["a1", "a2"]),
      [],
      ["INBOX"],
    );
    expect((await gmail.list(userId, { view: "inbox" })).items.map((c) => c.threadId)).toEqual([
      "tb",
    ]);
    expect(await historyOf(userId)).toEqual([
      { action: "email_archived", summary: "Archived 1 conversation", undoable: true },
    ]);
    // Undo = move back to the inbox.
    await gmail.unarchive(userId, ["ta"]);
    expect((await gmail.list(userId, { view: "inbox" })).items.map((c) => c.threadId)).toEqual([
      "tb",
      "ta",
    ]);
    expect(mailbox.get("a1")?.labelIds).toContain("INBOX");
  });

  it("marks read across the conversation, unread on the newest message only", async () => {
    const userId = await inbox();
    await gmail.markRead(userId, ["ta"], true);
    expect((await row(userId, "a1"))?.isUnread).toBe(false);
    expect((await row(userId, "a2"))?.isUnread).toBe(false);
    await gmail.markRead(userId, ["ta"], false);
    expect((await row(userId, "a1"))?.isUnread).toBe(false);
    expect((await row(userId, "a2"))?.isUnread).toBe(true);
    expect((await historyOf(userId)).map((h) => h.summary)).toEqual([
      "Marked as read 1 conversation",
      "Marked as unread 1 conversation",
    ]);
  });

  it("doesn't log history when opening a thread marks it read", async () => {
    const userId = await inbox();
    await gmail.markRead(userId, ["ta"], true, true);
    expect(await historyOf(userId)).toEqual([]);
  });

  it("stars the newest message and unstars all of them", async () => {
    const userId = await inbox();
    await gmail.star(userId, ["ta"], true);
    expect((await row(userId, "a2"))?.isStarred).toBe(true);
    expect((await row(userId, "a1"))?.isStarred).toBe(false);
    expect((await gmail.list(userId, { view: "starred" })).items.map((c) => c.threadId)).toEqual([
      "ta",
    ]);
    await gmail.star(userId, ["ta"], false);
    expect((await gmail.list(userId, { view: "starred" })).items).toEqual([]);
  });

  it("applies and removes labels, but not system ones", async () => {
    const userId = await inbox();
    await gmail.setLabel(userId, ["tb"], "Label_1", true);
    expect((await row(userId, "b1"))?.labelIds).toEqual(
      expect.arrayContaining(["INBOX", "Label_1"]),
    );
    await gmail.setLabel(userId, ["tb"], "Label_1", false);
    expect((await row(userId, "b1"))?.labelIds).not.toContain("Label_1");
    expect(() => gmail.setLabel(userId, ["tb"], "INBOX", true)).toThrow();
    expect(await gmail.labels(userId)).toEqual([{ id: "Label_1", name: "Clients", unread: 0 }]);
  });

  it("moves to trash and restores", async () => {
    const userId = await inbox();
    await gmail.trash(userId, ["tb"]);
    expect(mailbox.gateway.trashThread).toHaveBeenCalledWith(userId, "tb");
    expect((await gmail.list(userId, { view: "trash" })).items.map((c) => c.threadId)).toEqual([
      "tb",
    ]);
    await gmail.restore(userId, ["tb"]);
    expect((await gmail.list(userId, { view: "inbox" })).items.map((c) => c.threadId)).toContain(
      "tb",
    );
    expect((await historyOf(userId)).map((h) => h.action)).toEqual([
      "email_trashed",
      "email_restored",
    ]);
  });

  it("leaves everything unchanged when Gmail refuses", async () => {
    const userId = await inbox();
    mailbox.gateway.modifyMessages.mockRejectedValueOnce(new Error("503"));
    await expect(gmail.archive(userId, ["ta"])).rejects.toMatchObject({ code: "BAD_GATEWAY" });
    expect((await row(userId, "a1"))?.isArchived).toBe(false);
    expect(await historyOf(userId)).toEqual([]);
  });

  it("never touches another person's conversations", async () => {
    const owner = await inbox();
    const other = await seedUser("user_other");
    await connectGmail(other);
    expect(await gmail.archive(other, ["ta"])).toEqual({ count: 0 });
    expect(mailbox.gateway.modifyMessages).not.toHaveBeenCalled();
    expect((await row(owner, "a1"))?.isArchived).toBe(false);
  });

  it("deletes OneDesk's copies when Gmail is disconnected (D82)", async () => {
    const userId = await inbox();
    await integrations.disconnect(userId, "gmail");
    expect(await rows(userId)).toEqual([]);
  });
});

describe("dashboard mail", () => {
  it("counts unread inbox mail, lists the newest and what arrived while away", async () => {
    const userId = await seedUser();
    await connectGmail(userId);
    mailbox.add(
      msg("new", 5, { labelIds: ["INBOX", "UNREAD"] }),
      msg("older", 600, { labelIds: ["INBOX", "UNREAD"] }),
      msg("archived", 3, { labelIds: [] }),
    );
    await gmail.importMail(userId, NOW);
    await systemDb.execute(
      // last seen an hour ago
      `UPDATE users SET last_seen_at = '${minutesAgo(60).toISOString()}' WHERE id = '${userId}'` as never,
    );
    const summary = await new DashboardService().summary(userId, NOW);
    expect(summary.stats).toMatchObject({ unread: 2, urgent: 0, missedSinceAway: 1 });
    expect(summary.incoming.map((m) => m.subject)).toEqual(["Subject new", "Subject older"]);
    expect(summary.missed.mail.map((m) => m.subject)).toEqual(["Subject new"]);
    expect(summary.incoming[0]).toMatchObject({ fromName: "Asha Rao", priority: "normal" });
  });
});
