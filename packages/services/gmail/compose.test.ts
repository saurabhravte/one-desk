/**
 * Writing mail (T3.2, T3.3, T3.6, T3.9; D83–D85) against the test database and an
 * in-memory Gmail that reads back the real MIME we write: reply/forward forms, drafts,
 * attachments, send with an undo window, and that one person never touches another's.
 */
import { and, eq, systemDb } from "@repo/database";
import {
  connectedAccountsTable,
  emailsTable,
  historyLogTable,
  mailUploadsTable,
  scheduledActionsTable,
  userSettingsTable,
} from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { beforeEach, describe, expect, it } from "vitest";
import type { CorsairGateway } from "../clients/corsair";
import {
  createFakeCalendar,
  createFakeMailbox,
  parseRawMessage,
  type FakeMessage,
} from "../fake-corsair";
import HistoryService from "../history";
import IntegrationsService from "../integrations";
import UserService from "../user";
import { ConflictError, NotFoundError, ValidationError } from "../utils/errors";
import { RecordingQueue, setJobQueue } from "../utils/jobs";
import ComposeService, {
  ATTACHMENTS_MAX_BYTES,
  cleanFileName,
  purgeExpiredUploads,
  SendNotScheduledError,
} from "./compose";
import GmailService from "./index";
import { composeInputSchema, composeStateSchema, type ComposeInput } from "./model";

const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services").admin;
const users = new UserService();
const NOW = new Date("2026-12-21T10:00:00Z");
const later = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
const ME = "priya@gmail.test";

let mailbox: ReturnType<typeof createFakeMailbox>;
let queue: RecordingQueue;
let gmail: GmailService;
let compose: ComposeService;

function gateway(): CorsairGateway {
  return {
    gmail: mailbox.gateway,
    calendar: createFakeCalendar().gateway,
    connectionStatus: async () => ({ gmail: "connected" }),
    createConnectLink: async () => ({ connectUrl: "https://hub.test/x", expiresAt: null }),
    disconnect: async () => ({ disconnected: true }),
    accountEmail: async () => ME,
    deliveryHandler: () => (() => undefined) as never,
  };
}

async function seedUser(clerkId = "user_priya") {
  const { userId } = await users.upsertFromClerkProfile({
    clerkId,
    email: `${clerkId}@example.test`,
    firstName: "Priya",
    lastName: "Shah",
    imageUrl: null,
  });
  await systemDb.insert(connectedAccountsTable).values({
    userId,
    provider: "gmail",
    status: "connected",
    accountEmail: ME,
    backfilledAt: NOW,
  });
  return userId;
}

const fake = (id: string, extra: Partial<FakeMessage> = {}): FakeMessage => ({
  id,
  from: "Asha Rao <asha@example.com>",
  to: `Priya Shah <${ME}>, Karan <karan@example.com>`,
  cc: "Meera <meera@example.com>",
  subject: "Q1 budget",
  text: "Hi Priya,\nNumbers attached.\nAsha",
  receivedAt: new Date(NOW.getTime() - 3_600_000),
  labelIds: ["INBOX"],
  ...extra,
});

/** Imports the fake mailbox and returns our emails.id for a Gmail message. */
async function emailId(userId: string, externalId: string) {
  await gmail.importMail(userId, NOW);
  const [row] = await systemDb
    .select({ id: emailsTable.id })
    .from(emailsTable)
    .where(and(eq(emailsTable.userId, userId), eq(emailsTable.externalId, externalId)));
  return row!.id;
}

const fields = (input: ComposeInput) => composeInputSchema.parse(input);
const asha = { email: "asha@example.com", name: "Asha Rao" };

async function upload(userId: string, name = "notes.txt", data = Buffer.from("hello")) {
  return compose.saveUpload(userId, { filename: name, mimeType: "text/plain", data }, NOW);
}

async function action(id: string) {
  const [row] = await systemDb
    .select()
    .from(scheduledActionsTable)
    .where(eq(scheduledActionsTable.id, id));
  return row!;
}

beforeEach(async () => {
  await truncateAppTables(adminUrl);
  mailbox = createFakeMailbox();
  mailbox.setNow(NOW);
  queue = new RecordingQueue({ runsJobs: true });
  setJobQueue(queue);
  const history = new HistoryService();
  const integrations = new IntegrationsService(history, gateway);
  gmail = new GmailService(history, integrations, gateway);
  compose = new ComposeService(history, gmail, gateway);
});

describe("starting a reply or forward", () => {
  it("replies to the sender, quotes the message and threads it", async () => {
    const userId = await seedUser();
    mailbox.add(fake("m1"));
    const state = await compose.context(userId, "reply", await emailId(userId, "m1"));
    expect(composeStateSchema.parse(state)).toEqual(state);
    expect(state.to).toEqual([asha]);
    expect(state.cc).toEqual([]);
    expect(state.subject).toBe("Re: Q1 budget");
    expect(state.body).toMatch(
      /On .*, Asha Rao <asha@example.com> wrote:\n> Hi Priya,\n> Numbers attached\./,
    );
    expect(state.threading).toEqual({
      threadId: "m1",
      inReplyTo: "<m1@mail.test>",
      references: ["<m1@mail.test>"],
    });
  });

  it("replies to everyone except me, without repeating anyone", async () => {
    const userId = await seedUser();
    mailbox.add(fake("m1", { cc: `Meera <meera@example.com>, ${ME}, karan@example.com` }));
    const state = await compose.context(userId, "replyAll", await emailId(userId, "m1"));
    expect(state.to.map((a) => a.email)).toEqual(["asha@example.com", "karan@example.com"]);
    expect(state.cc.map((a) => a.email)).toEqual(["meera@example.com"]);
  });

  it("uses Reply-To, and answers my own message to the people it went to", async () => {
    const userId = await seedUser();
    mailbox.add(
      fake("m1", { headers: { "Reply-To": "Team <team@example.com>" } }),
      fake("m2", { from: `Priya <${ME}>`, to: "Karan <karan@example.com>", labelIds: ["SENT"] }),
    );
    expect((await compose.context(userId, "reply", await emailId(userId, "m1"))).to).toEqual([
      { email: "team@example.com", name: "Team" },
    ]);
    expect((await compose.context(userId, "reply", await emailId(userId, "m2"))).to).toEqual([
      { email: "karan@example.com", name: "Karan" },
    ]);
  });

  it("forwards with the original's details and attachments, leaving out what's too big", async () => {
    const userId = await seedUser();
    const pdf = Buffer.from("%PDF-1.7 budget");
    mailbox.add(
      fake("m1", {
        attachments: [
          { filename: "budget.pdf", mimeType: "application/pdf", size: pdf.length, data: pdf },
          { filename: "video.mov", mimeType: "video/quicktime", size: ATTACHMENTS_MAX_BYTES + 1 },
        ],
      }),
    );
    const state = await compose.context(userId, "forward", await emailId(userId, "m1"));
    expect(state.subject).toBe("Fwd: Q1 budget");
    expect(state.to).toEqual([]);
    expect(state.threading).toBeNull();
    expect(state.body).toContain("---------- Forwarded message ---------");
    expect(state.body).toContain("From: Asha Rao <asha@example.com>");
    expect(state.attachments).toEqual([
      expect.objectContaining({
        filename: "budget.pdf",
        mimeType: "application/pdf",
        size: pdf.length,
      }),
    ]);
    expect(state.leftOut).toEqual(["video.mov"]);
    const [stored] = await systemDb.select().from(mailUploadsTable);
    expect(stored!.data.equals(pdf)).toBe(true);
  });

  it("says a message doesn't exist rather than whose it is", async () => {
    const owner = await seedUser("user_a");
    const other = await seedUser("user_b");
    mailbox.add(fake("m1"));
    const id = await emailId(owner, "m1");
    await expect(compose.context(other, "reply", id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("drafts", () => {
  it("saves the form as a Gmail draft with the real message, then updates the same draft", async () => {
    const userId = await seedUser();
    const file = await upload(userId, "budget.csv", Buffer.from("a,b\n1,2"));
    const { draftId } = await compose.saveDraft(
      userId,
      fields({
        to: [asha],
        bcc: [{ email: "boss@example.com" }],
        subject: "Budget — नमस्ते",
        body: "Draft one",
        attachmentIds: [file.id],
      }),
    );
    const raw = mailbox.gateway.createDraft.mock.calls[0]![1];
    const parsed = parseRawMessage(raw);
    expect(parsed.headers.from).toBe(`Priya Shah <${ME}>`);
    expect(parsed.headers.bcc).toBe("boss@example.com");
    expect(parsed.text).toBe("Draft one");
    expect(parsed.attachments[0]).toMatchObject({ filename: "budget.csv", size: 7 });

    const again = await compose.saveDraft(
      userId,
      fields({ draftId, to: [asha], body: "Draft two" }),
    );
    expect(again.draftId).toBe(draftId);
    expect(mailbox.drafts()).toHaveLength(1);
    expect(mailbox.drafts()[0]!.message.text).toBe("Draft two");
  });

  it("starts a new draft when the old one was removed in Gmail", async () => {
    const userId = await seedUser();
    const { draftId } = await compose.saveDraft(userId, fields({ body: "one" }));
    await mailbox.gateway.deleteDraft(userId, draftId);
    const next = await compose.saveDraft(userId, fields({ draftId, body: "two" }));
    expect(next.draftId).not.toBe(draftId);
    expect(mailbox.drafts().map((d) => d.message.text)).toEqual(["two"]);
  });

  it("lists drafts and reopens one with its recipients, threading and attachments", async () => {
    const userId = await seedUser();
    mailbox.add(fake("m1"));
    const context = await compose.context(userId, "reply", await emailId(userId, "m1"));
    const file = await upload(userId);
    const { draftId } = await compose.saveDraft(
      userId,
      fields({
        ...context,
        draftId: undefined,
        bcc: [{ email: "boss@example.com" }],
        attachmentIds: [file.id],
      }),
    );

    const { items } = await compose.drafts(userId);
    expect(items).toEqual([
      expect.objectContaining({ draftId, subject: "Re: Q1 budget", to: "Asha Rao" }),
    ]);

    const reopened = await compose.draft(userId, draftId);
    expect(reopened).toMatchObject({
      draftId,
      mode: "reply",
      subject: "Re: Q1 budget",
      to: [asha],
      bcc: [{ email: "boss@example.com", name: "" }],
      threading: { threadId: "m1", inReplyTo: "<m1@mail.test>", references: ["<m1@mail.test>"] },
    });
    expect(reopened.body).toContain("> Numbers attached.");
    expect(reopened.attachments).toEqual([
      expect.objectContaining({ filename: "notes.txt", size: 5 }),
    ]);
  });

  it("discards a draft and its attachments, and doesn't mind if it's already gone", async () => {
    const userId = await seedUser();
    const file = await upload(userId);
    const { draftId } = await compose.saveDraft(userId, fields({ attachmentIds: [file.id] }));
    await compose.deleteDraft(userId, draftId, [file.id]);
    expect(mailbox.drafts()).toEqual([]);
    expect(await systemDb.select().from(mailUploadsTable)).toEqual([]);
    await expect(compose.deleteDraft(userId, draftId)).resolves.toBeUndefined();
    await expect(compose.draft(userId, draftId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("refuses a header hidden in the subject, in plain words", async () => {
    const userId = await seedUser();
    await expect(
      compose.saveDraft(userId, fields({ to: [asha], subject: "Hi\r\nBcc: spy@evil.test" })),
    ).rejects.toThrow(ValidationError);
    expect(mailbox.drafts()).toEqual([]);
  });
});

describe("sending with an undo window", () => {
  it("schedules the send after the undo window, holding no message content", async () => {
    const userId = await seedUser();
    const sent = await compose.send(
      userId,
      fields({ to: [asha], subject: "Hello", body: "Secret plans" }),
      NOW,
    );
    expect(sent).toMatchObject({ undoSeconds: 10, sendAt: later(10).toISOString() });
    const row = await action(sent.actionId);
    expect(row).toMatchObject({ status: "pending", kind: "send_email" });
    expect(JSON.stringify(row.payload)).not.toContain("Secret plans");
    expect(queue.jobs).toEqual([
      {
        name: "gmail-send",
        data: { userId, actionId: sent.actionId },
        options: { startAfterSeconds: 10, singletonKey: `gmail-send:${sent.actionId}` },
      },
    ]);
    expect(mailbox.drafts()).toHaveLength(1); // nothing sent yet
  });

  it("uses the person's own undo setting", async () => {
    const userId = await seedUser();
    await systemDb
      .update(userSettingsTable)
      .set({ undoSendSeconds: 30 })
      .where(eq(userSettingsTable.userId, userId));
    expect((await compose.send(userId, fields({ to: [asha] }), NOW)).undoSeconds).toBe(30);
  });

  it("sends when the window ends: in Gmail, in Sent, in history, uploads gone", async () => {
    const userId = await seedUser();
    mailbox.add(fake("m1"));
    const context = await compose.context(userId, "reply", await emailId(userId, "m1"));
    const file = await upload(userId);
    const { actionId } = await compose.send(
      userId,
      fields({ ...context, draftId: undefined, body: "Thanks!", attachmentIds: [file.id] }),
      NOW,
    );

    await expect(compose.runScheduledSend(userId, actionId, later(1))).rejects.toThrow("isn't due");
    expect(await compose.runScheduledSend(userId, actionId, later(10))).toBe("done");

    expect(mailbox.drafts()).toEqual([]);
    const [sentRow] = await systemDb
      .select()
      .from(emailsTable)
      .where(and(eq(emailsTable.userId, userId), eq(emailsTable.threadId, "m1")))
      .orderBy(emailsTable.receivedAt);
    expect(sentRow).toBeDefined();
    const sentList = await gmail.list(userId, { view: "sent" });
    expect(sentList.items.map((c) => c.subject)).toEqual(["Re: Q1 budget"]);
    expect(await action(actionId)).toMatchObject({ status: "done" });
    expect(await systemDb.select().from(mailUploadsTable)).toEqual([]);
    const history = await systemDb
      .select({
        action: historyLogTable.action,
        summary: historyLogTable.summary,
        undoable: historyLogTable.undoable,
      })
      .from(historyLogTable)
      .where(eq(historyLogTable.userId, userId));
    expect(history).toEqual([
      {
        action: "email_replied",
        summary: "Replied with “Re: Q1 budget” to asha@example.com",
        undoable: false,
      },
    ]);
    // Running the job twice never sends twice.
    expect(await compose.runScheduledSend(userId, actionId, later(20))).toBe("done");
    expect(mailbox.gateway.sendDraft).toHaveBeenCalledTimes(1);
  });

  it("undo keeps the draft and stops the send; too late is said plainly", async () => {
    const userId = await seedUser();
    const first = await compose.send(userId, fields({ to: [asha], body: "Oops" }), NOW);
    expect(await compose.cancelSend(userId, first.actionId, later(3))).toEqual({
      draftId: first.draftId,
    });
    expect(await compose.runScheduledSend(userId, first.actionId, later(10))).toBe("cancelled");
    expect(mailbox.gateway.sendDraft).not.toHaveBeenCalled();
    expect(mailbox.drafts()).toHaveLength(1);
    await expect(compose.cancelSend(userId, first.actionId)).rejects.toMatchObject({
      userMessage: expect.stringContaining("That send was already undone."),
    });

    const second = await compose.send(userId, fields({ to: [asha] }), NOW);
    await compose.runScheduledSend(userId, second.actionId, later(10));
    const tooLate = compose.cancelSend(userId, second.actionId);
    await expect(tooLate).rejects.toBeInstanceOf(ConflictError);
    await expect(tooLate).rejects.toMatchObject({
      userMessage: expect.stringContaining("Too late to undo"),
    });
  });

  it("records a failed send in plain words and keeps the draft", async () => {
    const userId = await seedUser();
    const refused = await compose.send(userId, fields({ to: [asha] }), NOW);
    mailbox.gateway.sendDraft.mockRejectedValueOnce(
      Object.assign(new Error("boom"), { status: 500 }),
    );
    expect(await compose.runScheduledSend(userId, refused.actionId, later(10))).toBe("failed");
    expect(await compose.sendStatus(userId, refused.actionId)).toEqual({
      status: "failed",
      message: "Gmail didn't send it. It's still in your drafts.",
    });

    const removed = await compose.send(userId, fields({ to: [asha] }), NOW);
    await mailbox.gateway.deleteDraft(userId, removed.draftId);
    expect(await compose.runScheduledSend(userId, removed.actionId, later(10))).toBe("failed");
    expect((await compose.sendStatus(userId, removed.actionId)).message).toBe(
      "The draft was removed in Gmail, so nothing was sent.",
    );
  });

  it("refuses to send to nobody, or when nothing would run the send", async () => {
    const userId = await seedUser();
    await expect(compose.send(userId, fields({ body: "x" }), NOW)).rejects.toMatchObject({
      userMessage: expect.stringContaining("Add at least one person to send this to."),
    });
    setJobQueue(new RecordingQueue());
    await expect(compose.send(userId, fields({ to: [asha] }), NOW)).rejects.toBeInstanceOf(
      SendNotScheduledError,
    );
    expect(mailbox.drafts()).toEqual([]);
  });

  it("never lets another person undo, check or use what's mine", async () => {
    const owner = await seedUser("user_a");
    const other = await seedUser("user_b");
    const file = await upload(owner);
    const { actionId } = await compose.send(owner, fields({ to: [asha] }), NOW);
    await expect(compose.cancelSend(other, actionId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(compose.sendStatus(other, actionId)).rejects.toBeInstanceOf(NotFoundError);
    expect(await compose.runScheduledSend(other, actionId, later(10))).toBe("cancelled");
    await expect(
      compose.saveDraft(other, fields({ to: [asha], attachmentIds: [file.id] })),
    ).rejects.toMatchObject({
      userMessage: expect.stringContaining("One of the attachments has expired"),
    });
    await compose.removeUploads(other, [file.id]);
    expect(await systemDb.select().from(mailUploadsTable)).toHaveLength(1);
    expect(await action(actionId)).toMatchObject({ status: "pending" });
  });
});

describe("attachments", () => {
  it("keeps just a safe file name and a real type", async () => {
    expect(cleanFileName("C:\\Users\\me\\report.pdf")).toBe("report.pdf");
    expect(cleanFileName("../../etc/passwd")).toBe("passwd");
    expect(cleanFileName('bad\u0000"name\n.txt')).toBe("badname.txt");
    expect(cleanFileName("..")).toBe("attachment");
    expect(cleanFileName(`${"a".repeat(300)}.pdf`)).toMatch(/^a{251}\.pdf$/);
    const userId = await seedUser();
    const saved = await compose.saveUpload(
      userId,
      { filename: "x.bin", mimeType: "not a type", data: Buffer.from([1, 2, 3]) },
      NOW,
    );
    expect(saved).toMatchObject({
      filename: "x.bin",
      mimeType: "application/octet-stream",
      size: 3,
    });
  });

  it("refuses empty and oversized files, and messages over the total limit", async () => {
    const userId = await seedUser();
    await expect(upload(userId, "empty.txt", Buffer.alloc(0))).rejects.toMatchObject({
      userMessage: expect.stringContaining("That file is empty."),
    });
    await expect(
      upload(userId, "big.bin", Buffer.alloc(ATTACHMENTS_MAX_BYTES + 1)),
    ).rejects.toMatchObject({ userMessage: expect.stringContaining("Files can be up to 10 MB.") });
    const a = await upload(userId, "a.bin", Buffer.alloc(6 * 1024 * 1024));
    const b = await upload(userId, "b.bin", Buffer.alloc(6 * 1024 * 1024));
    await expect(
      compose.saveDraft(userId, fields({ to: [asha], attachmentIds: [a.id, b.id] })),
    ).rejects.toMatchObject({
      userMessage: expect.stringContaining("Attachments can add up to 10 MB per email."),
    });
  });

  it("forgets uploads after a day", async () => {
    const userId = await seedUser();
    const file = await upload(userId);
    expect(await purgeExpiredUploads(NOW)).toBe(0);
    expect(await purgeExpiredUploads(new Date(Date.now() + 25 * 3_600_000))).toBe(1);
    await expect(
      compose.saveDraft(userId, fields({ to: [asha], attachmentIds: [file.id] })),
    ).rejects.toMatchObject({ userMessage: expect.stringContaining("has expired") });
  });
});

describe("labels", () => {
  it("creates a label, and explains a duplicate", async () => {
    const userId = await seedUser();
    expect(await gmail.createLabel(userId, "Receipts")).toMatchObject({
      name: "Receipts",
      unread: 0,
    });
    await expect(gmail.createLabel(userId, "receipts")).rejects.toMatchObject({
      userMessage: expect.stringContaining("You already have a label with that name."),
    });
  });
});
