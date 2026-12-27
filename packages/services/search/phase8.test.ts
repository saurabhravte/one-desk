/**
 * Phase 8 services: Gmail query compiler and rank fusion (T8.6, T8.8); streamed reply
 * extraction (T8.3); search by words, meaning and Gmail with filters, per person
 * (T8.7, T8.8); push → one queued sync, repeats skipped (T8.1, T8.2); sync jobs tell the
 * person's tabs; reconcile once a minute (T8.4).
 */
import { eq, systemDb } from "@repo/database";
import {
  calendarEventsTable,
  connectedAccountsTable,
  embeddingsTable,
  emailsTable,
} from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type AiService from "../ai";
import { ReplyExtractor } from "../ai/stream";
import type { CorsairGateway } from "../clients/corsair";
import { requestSse, type LlmClient } from "../clients/llm";
import { createOpenAiClient } from "../clients/openai";
import HistoryService from "../history";
import { MemoryHub, setRealtime, type RealtimeTopic } from "../realtime";
import SyncService from "../sync";
import UserService from "../user";
import { RecordingQueue, setJobQueue } from "../utils/jobs";
import WebhooksService from "../webhooks";
import EmbeddingsService from "./embeddings";
import SearchService from "./index";
import { searchInputSchema } from "./model";
import { compileGmailQuery, dayStartSeconds, fuse, plainWords } from "./query";

const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services").admin;
const users = new UserService();

describe("friendly filters → Gmail query (T8.6)", () => {
  it("turns operators people type into plain words", () => {
    expect(plainWords('from:boss "budget" -draft (q3 OR q4) label:x')).toBe(
      "from boss budget draft q3 q4 label x",
    );
  });

  it("compiles each filter, quoting names and including the end day", () => {
    expect(
      compileGmailQuery({
        text: "budget",
        from: "Priya Shah",
        after: "2026-12-01",
        before: "2026-12-31",
        hasAttachment: true,
        unread: true,
        label: { id: "Label_1", name: 'Clients "A"' },
      }),
    ).toBe(
      // 2026-12-01 00:00 and 2027-01-01 00:00 UTC
      'budget from:"Priya Shah" after:1796083200 before:1798761600 has:attachment is:unread label:"Clients A"',
    );
    // Days start where the person is: midnight in Kolkata is 18:30 UTC the day before.
    expect(compileGmailQuery({ after: "2026-12-01", before: "2026-12-01" }, "Asia/Kolkata")).toBe(
      `after:${Date.UTC(2026, 10, 30, 18, 30) / 1000} before:${Date.UTC(2026, 11, 1, 18, 30) / 1000}`,
    );
    // Across a DST change (New York, 8 March 2026): the day still starts at local midnight.
    expect(dayStartSeconds("2026-03-08", "America/New_York")).toBe(Date.UTC(2026, 2, 8, 5) / 1000);
    expect(dayStartSeconds("2026-03-09", "America/New_York")).toBe(Date.UTC(2026, 2, 9, 4) / 1000);
    expect(compileGmailQuery({ from: "sam@acme.test" })).toBe("from:sam@acme.test");
    expect(compileGmailQuery({ from: 'x" OR from:y' })).toBe('from:"x OR from:y"');
  });

  it("asks for words or a filter, and dates in order", () => {
    expect(searchInputSchema.safeParse({}).success).toBe(false);
    expect(
      searchInputSchema.safeParse({ text: "a", after: "2026-12-10", before: "2026-12-01" }).success,
    ).toBe(false);
    expect(searchInputSchema.parse({ unread: true })).toMatchObject({ scope: "all", limit: 20 });
  });

  it("fuses ranked lists, rewarding items found more than one way", () => {
    const fused = fuse([
      { source: "words", items: [{ key: "a" }, { key: "b" }] },
      { source: "meaning", items: [{ key: "b" }, { key: "c" }] },
    ]);
    expect(fused.map((f) => [f.item.key, f.sources])).toEqual([
      ["b", ["words", "meaning"]],
      ["a", ["words"]],
      ["c", ["meaning"]],
    ]);
  });
});

describe("streamed replies (T8.3)", () => {
  it("passes on the reply of an answer as it arrives, escapes and all", () => {
    const out: string[] = [];
    const x = new ReplyExtractor((t) => out.push(t));
    for (const chunk of [
      '{"kind":"ans',
      'wer","reply":"Hel',
      "lo\\",
      "n\\u00e9",
      'té \\"x\\"',
      '","tool":null}',
    ]) {
      x.push(chunk);
    }
    expect(out.join("")).toBe('Hello\nété "x"');
  });

  it("holds text until it knows the kind, and shows nothing for a tool step", () => {
    const shown: string[] = [];
    const late = new ReplyExtractor((t) => shown.push(t));
    late.push('{"reply":"Sure');
    expect(shown).toEqual([]);
    late.push('","kind":"answer"}');
    expect(shown.join("")).toBe("Sure");
    const tool: string[] = [];
    const t = new ReplyExtractor((s) => tool.push(s));
    t.push('{"kind":"tool","reply":"Looking…","tool":"search_mail"}');
    expect(tool).toEqual([]);
  });

  it("reads OpenAI's event stream into text and usage", async () => {
    const events = [
      { type: "response.output_text.delta", delta: '{"kind":"answer",' },
      { type: "response.output_text.delta", delta: '"reply":"Hi"}' },
      { type: "response.completed", response: { usage: { input_tokens: 7, output_tokens: 3 } } },
    ];
    const body = new ReadableStream({
      start(c) {
        for (const e of events)
          c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\r\n\r\n`));
        c.close();
      },
    });
    const fetchImpl = vi.fn(
      async () => new Response(body, { status: 200 }),
    ) as unknown as typeof fetch;
    const pieces: string[] = [];
    const client = createOpenAiClient("sk-test", fetchImpl);
    const out = await client.stream!({ model: "m", messages: [] }, (p) => pieces.push(p));
    expect(out).toEqual({
      text: '{"kind":"answer","reply":"Hi"}',
      usage: { inputTokens: 7, outputTokens: 3 },
    });
    expect(pieces).toHaveLength(2);
    await expect(
      requestSse(
        vi.fn(
          async () => new Response(JSON.stringify({}), { status: 401 }),
        ) as unknown as typeof fetch,
        "https://x.test",
        {},
        1000,
        () => undefined,
      ),
    ).rejects.toMatchObject({ kind: "auth" });
  });
});

/** Fake embeddings: money words point one way, everything else another. */
const MONEY = /invoice|bill|payment|receipt/i;
function vectorFor(text: string): number[] {
  const v = new Array<number>(1536).fill(0);
  v[MONEY.test(text) ? 0 : 1] = 1;
  v[2] = 0.05;
  return v;
}
const embedClient: LlmClient = {
  provider: "openai",
  checkKey: async () => undefined,
  complete: async () => ({ text: "", usage: { inputTokens: 0, outputTokens: 0 } }),
  embed: async (texts) => ({
    vectors: texts.map(vectorFor),
    model: "text-embedding-3-small",
    usage: { inputTokens: 1 },
  }),
};
const ai = {
  run: vi.fn((_u: string, _m: string, fn: (c: LlmClient, model: string) => unknown) =>
    fn(embedClient, "gpt"),
  ),
} as unknown as AiService;

async function seed(clerkId: string) {
  const { userId } = await users.upsertFromClerkProfile({
    clerkId,
    email: `${clerkId}@example.test`,
    firstName: "Priya",
    lastName: null,
    imageUrl: null,
  });
  const [gmail] = await systemDb
    .insert(connectedAccountsTable)
    .values({ userId, provider: "gmail", status: "connected" })
    .returning();
  const [cal] = await systemDb
    .insert(connectedAccountsTable)
    .values({ userId, provider: "google_calendar", status: "connected" })
    .returning();
  return { userId, gmailAccount: gmail!.id, calendarAccount: cal!.id };
}

async function mail(
  who: Awaited<ReturnType<typeof seed>>,
  externalId: string,
  values: Partial<typeof emailsTable.$inferInsert>,
) {
  const [row] = await systemDb
    .insert(emailsTable)
    .values({
      userId: who.userId,
      connectedAccountId: who.gmailAccount,
      externalId,
      threadId: `t-${externalId}`,
      receivedAt: new Date("2026-12-20T10:00:00Z"),
      ...values,
    })
    .returning();
  return row!;
}

describe("search (T8.7, T8.8)", () => {
  beforeEach(async () => {
    await truncateAppTables(adminUrl);
    vi.mocked(ai.run).mockClear();
  });

  it("finds mail and events by words, by meaning and in Gmail, for the person only", async () => {
    const me = await seed("user_me");
    const other = await seed("user_other");
    await mail(me, "m1", {
      subject: "Invoice for December",
      fromName: "Acme Billing",
      fromEmail: "billing@acme.test",
      snippet: "Please pay by Friday",
      hasAttachments: true,
    });
    await mail(me, "m2", {
      subject: "Lunch on Friday?",
      fromName: "Sam",
      fromEmail: "sam@example.test",
      snippet: "Pizza or ramen",
      isUnread: true,
    });
    await mail(other, "x1", { subject: "Invoice for December (theirs)", fromEmail: "a@b.test" });
    await systemDb.insert(calendarEventsTable).values({
      userId: me.userId,
      connectedAccountId: me.calendarAccount,
      externalId: "e1",
      title: "Friday planning",
      startAt: new Date("2026-12-26T09:00:00Z"),
      endAt: new Date("2026-12-26T10:00:00Z"),
    });

    const embeddings = new EmbeddingsService(ai);
    expect(await embeddings.embedNew(me.userId)).toEqual({ embedded: 3, more: false });
    expect(
      await systemDb.select().from(embeddingsTable).where(eq(embeddingsTable.userId, me.userId)),
    ).toHaveLength(3);
    // Nothing left to do the second time.
    expect(await embeddings.embedNew(me.userId)).toEqual({ embedded: 0, more: false });

    const gateway = {
      gmail: {
        listMessageIds: vi.fn(async () => ({
          ids: [
            { id: "m1", threadId: "t-m1" },
            { id: "old1", threadId: "t-old1" },
          ],
          nextPageToken: null,
        })),
        getMessage: vi.fn(async () => ({
          id: "old1",
          threadId: "t-old1",
          labelIds: ["INBOX"],
          snippet: "From last year",
          internalDate: String(Date.parse("2025-03-01T00:00:00Z")),
          payload: {
            headers: [
              { name: "Subject", value: "Old invoice" },
              { name: "From", value: "Acme <billing@acme.test>" },
            ],
          },
        })),
      },
    } as unknown as CorsairGateway;
    const search = new SearchService(embeddings, () => gateway);

    // Words: "friday" finds both mails and the event; the other person's mail never shows.
    const words = await search.search(me.userId, searchInputSchema.parse({ text: "friday" }));
    expect(
      words.results
        .filter((r) => r.sources.includes("words"))
        .map((r) => (r.kind === "mail" ? r.subject : r.title))
        .sort(),
    ).toEqual(["Friday planning", "Invoice for December", "Lunch on Friday?"]);

    // Meaning: "bill" isn't in the invoice email, but it means the same; Gmail adds an older one.
    const meaning = await search.search(me.userId, searchInputSchema.parse({ text: "bill" }));
    const invoice = meaning.results.find(
      (r) => r.kind === "mail" && r.subject === "Invoice for December",
    );
    expect(invoice?.sources).toEqual(expect.arrayContaining(["meaning", "gmail"]));
    expect(
      meaning.results.find((r) => r.kind === "mail" && r.subject === "Old invoice"),
    ).toMatchObject({
      id: null,
      sources: ["gmail"],
    });
    expect(meaning.results.some((r) => r.kind === "mail" && r.subject.includes("theirs"))).toBe(
      false,
    );
    expect(gateway.gmail.listMessageIds).toHaveBeenLastCalledWith(me.userId, {
      q: "bill",
      maxResults: 20,
    });

    // Filters: unread mail only; attachments only.
    const unread = await search.search(
      me.userId,
      searchInputSchema.parse({ unread: true, scope: "mail" }),
    );
    expect(
      unread.results
        .filter((r) => r.sources.includes("words"))
        .map((r) => r.kind === "mail" && r.subject),
    ).toEqual(["Lunch on Friday?"]);
    const files = await search.search(
      me.userId,
      searchInputSchema.parse({ text: "december", hasAttachment: true }),
    );
    expect(files.results.every((r) => r.kind === "mail")).toBe(true);
  });

  it("says when meaning search isn't available", async () => {
    const me = await seed("user_me");
    await mail(me, "m1", { subject: "Invoice", fromEmail: "a@b.test" });
    const search = new SearchService({ embedQuery: async () => null }, () => null);
    const out = await search.search(me.userId, searchInputSchema.parse({ text: "invoice" }));
    expect(out.results).toHaveLength(1);
    expect(out.notes[0]).toMatch(/Searching by meaning needs/);
  });
});

describe("push, sync and reconcile (T8.1–T8.4)", () => {
  let queue: RecordingQueue;
  const gmail = {
    sync: vi.fn(async () => ({ changed: 2, importStarted: false, sync: {} as never })),
  };
  const calendar = {
    sync: vi.fn(async () => ({ changed: 0, importStarted: false, sync: {} as never })),
  };
  const sync = new SyncService(gmail, calendar);
  const webhooks = new WebhooksService(users, new HistoryService(), undefined, sync);

  beforeEach(async () => {
    await truncateAppTables(adminUrl);
    queue = new RecordingQueue();
    setJobQueue(queue);
  });

  it("queues one Gmail sync per notification and skips repeats", async () => {
    const me = await seed("user_me");
    const data = { type: "messageReceived", historyId: "991", message: { id: "m9" } };
    expect(await webhooks.handleCorsairChange("gmail", me.userId, data)).toEqual({
      status: "processed",
      eventType: "gmail.messageReceived",
    });
    expect(await webhooks.handleCorsairChange("gmail", me.userId, data)).toMatchObject({
      status: "skipped",
      reason: "duplicate",
    });
    expect(queue.jobs).toEqual([
      {
        name: "gmail-sync",
        data: { userId: me.userId },
        options: { singletonKey: `gmail-sync:${me.userId}`, startAfterSeconds: 2 },
      },
    ]);
    expect(
      await webhooks.handleCorsairChange("gmail", "8f1d6c2e-0000-4000-8000-0000000000ff", data),
    ).toEqual({ status: "rejected", reason: "unknown-tenant" });
  });

  it("tells the person's tabs after a sync that changed something, and reconciles once a minute", async () => {
    const me = await seed("user_me");
    const hub = new MemoryHub();
    setRealtime(hub);
    const heard: RealtimeTopic[] = [];
    const stop = hub.subscribe(me.userId, (t) => heard.push(t));
    await sync.runGmail(me.userId);
    await sync.runCalendar(me.userId);
    stop();
    expect(heard).toEqual(["mail"]);
    expect(queue.jobs.map((j) => j.name)).toEqual(["embed-new"]);

    const now = new Date("2026-12-26T10:00:00Z");
    expect(await sync.reconcile(me.userId, now)).toEqual({ queued: true });
    expect(await sync.reconcile(me.userId, new Date(now.getTime() + 30_000))).toEqual({
      queued: false,
    });
    expect(queue.jobs.map((j) => j.name)).toEqual(["embed-new", "gmail-sync", "calendar-sync"]);
  });
});
