/**
 * The Phase 6 apps (T6.1–T6.8) against the test database and a fake apps gateway:
 * every call is for the signed-in person only and only when the app is connected; answers
 * are read into small shapes; writes are recorded; Slack's "ok: false" is said plainly;
 * nothing off the allowlist can be called; and the assistant's app writes are held by
 * Corsair until approved, then run exactly as previewed.
 */
import { and, eq, systemDb } from "@repo/database";
import { agentMessagesTable, connectedAccountsTable, historyLogTable } from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AgentService from "../ai/agent";
import type AiService from "../ai/index";
import CalendarService from "../calendar";
import { assertAppEndpoint, type CorsairGateway } from "../clients/corsair";
import type { CompleteRequest, LlmClient } from "../clients/llm";
import DocsService from "../docs";
import DriveService from "../drive";
import { createFakeApprovals, createFakeApps } from "../fake-corsair";
import GithubService from "../github";
import GmailService from "../gmail";
import ComposeService from "../gmail/compose";
import HistoryService from "../history";
import IntegrationsService from "../integrations";
import JiraService from "../jira";
import MeetService from "../meet";
import SheetsService from "../sheets";
import SlackService from "../slack";
import UserService from "../user";
import { AppClient, type AppProvider } from "../apps/shared";

const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services").admin;
const users = new UserService();
const SHEET = "1AbCdEfGhIjKlMnOpQrStUv";
const DOC = "1DocDocDocDocDocDocDoc";

let fake: ReturnType<typeof createFakeApps>;
let approvals: ReturnType<typeof createFakeApprovals>;
let history: HistoryService;
let client: AppClient;
let set: {
  drive: DriveService;
  sheets: SheetsService;
  docs: DocsService;
  meet: MeetService;
  slack: SlackService;
  github: GithubService;
  jira: JiraService;
};

const noCorsair = () => null as unknown as CorsairGateway;

async function seedUser(clerkId: string, apps: AppProvider[] = []) {
  const { userId } = await users.upsertFromClerkProfile({
    clerkId,
    email: `${clerkId}@example.test`,
    firstName: "Priya",
    lastName: null,
    imageUrl: null,
  });
  if (apps.length) {
    await systemDb
      .insert(connectedAccountsTable)
      .values(apps.map((provider) => ({ userId, provider, status: "connected" as const })));
  }
  return userId;
}

const ALL: AppProvider[] = [
  "google_drive",
  "google_sheets",
  "google_docs",
  "google_meet",
  "slack",
  "github",
  "jira",
];

beforeEach(async () => {
  await truncateAppTables(adminUrl);
  approvals = createFakeApprovals();
  fake = createFakeApps(
    {
      "googledrive.files.list": () => ({
        files: [
          {
            id: "f1",
            name: "Budget",
            mimeType: "application/vnd.google-apps.spreadsheet",
            modifiedTime: "2026-12-24T10:00:00Z",
            webViewLink: "https://docs.google.com/x",
            owners: [{ displayName: "Priya" }],
          },
          { id: "f2", name: "Logo.png", mimeType: "image/png", webViewLink: "javascript:alert(1)" },
          { name: "no id" },
        ],
        nextPageToken: "next",
      }),
      "googlesheets.spreadsheets.list": () => ({ files: [{ id: SHEET, name: "Budget" }] }),
      "googlesheets.sheets.listSheetsInSpreadsheet": () => ({
        sheets: [{ title: "Q1" }, { properties: { title: "Q2" } }],
      }),
      "googlesheets.values.get": () => ({ values: [["Item", "Cost"], ["Pens", 3], ["Desk"]] }),
      "googlesheets.values.append": () => ({ updates: { updatedRange: "'Q1'!A4:B4" } }),
      "googledocs.documents.searchDocuments": () => ({ files: [{ id: DOC, name: "Plan" }] }),
      "googledocs.documents.getDocumentPlaintext": () => ({
        title: "Plan",
        text: "Hello world",
        wordCount: 2,
      }),
      "googledocs.documents.createDocumentMarkdown": () => ({ documentId: DOC }),
      "googlemeet.spaces.create": () => ({
        meetingUri: "https://meet.google.com/abc-defg-hij",
        meetingCode: "abc-defg-hij",
      }),
      "googlemeet.conferenceRecords.list": () => ({
        conferenceRecords: [{ name: "conferenceRecords/1", startTime: "2026-12-20T10:00:00Z" }],
      }),
      "slack.channels.list": () => ({
        ok: true,
        channels: [
          { id: "C0123456", name: "general", is_member: true },
          { id: "C0999999", name: "random" },
        ],
      }),
      "slack.channels.getHistory": () => ({
        ok: true,
        messages: [{ ts: "1766800000.000100", text: "Ship it", user: "U1" }],
      }),
      "slack.users.get": () => ({
        ok: true,
        user: { name: "sam", profile: { display_name: "Sam" } },
      }),
      "slack.messages.post": (args) =>
        args.channel === "C0999999"
          ? { ok: false, error: "not_in_channel" }
          : { ok: true, ts: "1766800001.000200" },
      "github.search.issues": () => ({
        items: [
          {
            id: 7,
            number: 42,
            title: "Fix login",
            repositoryUrl: "https://api.github.com/repos/acme/app",
            htmlUrl: "https://github.com/acme/app/issues/42",
          },
        ],
      }),
      "github.issues.create": () => ({
        number: 43,
        htmlUrl: "https://github.com/acme/app/issues/43",
      }),
      "jira.issues.search": () => ({
        issues: [
          {
            key: "OPS-7",
            self: "https://acme.atlassian.net/rest/api/3/issue/1",
            fields: { summary: "Rotate keys", status: { name: "To Do" }, project: { name: "Ops" } },
          },
        ],
      }),
      "jira.projects.list": () => ({ values: [{ key: "OPS", name: "Ops" }] }),
      "jira.issues.getTransitions": () => ({ transitions: [{ id: "31", name: "Done" }] }),
      "jira.issues.create": () => ({
        key: "OPS-8",
        self: "https://acme.atlassian.net/rest/api/3/issue/2",
      }),
      "jira.issues.transition": () => ({ success: true }),
    },
    approvals,
  );
  history = new HistoryService();
  const integrations = new IntegrationsService(history, noCorsair);
  client = new AppClient(integrations, history, () => fake.gateway);
  set = {
    drive: new DriveService(client),
    sheets: new SheetsService(client),
    docs: new DocsService(client),
    meet: new MeetService(client),
    slack: new SlackService(client),
    github: new GithubService(client),
    jira: new JiraService(client),
  };
});

describe("reading the apps", () => {
  it("reads each app into small, safe shapes, for the signed-in person only", async () => {
    const me = await seedUser("user_me", ALL);
    expect(await set.drive.list(me)).toEqual({
      items: [
        {
          id: "f1",
          name: "Budget",
          kind: "sheet",
          modifiedAt: "2026-12-24T10:00:00Z",
          url: "https://docs.google.com/x",
          owner: "Priya",
        },
        { id: "f2", name: "Logo.png", kind: "image", modifiedAt: null, url: null, owner: null },
      ],
      nextPageToken: "next",
    });
    await set.drive.list(me, { query: "it's" });
    expect(fake.calls.at(-1)?.args.q).toBe("trashed = false and fullText contains 'it\\'s'");

    expect((await set.sheets.tabs(me, SHEET)).tabs).toEqual(["Q1", "Q2"]);
    expect(await set.sheets.read(me, { spreadsheetId: SHEET, sheet: "Q1" })).toEqual({
      rows: [["Item", "Cost"], ["Pens", "3"], ["Desk"]],
      truncated: false,
    });
    expect(fake.calls.at(-1)?.args.range).toBe("'Q1'!A1:Z201");
    expect((await set.docs.read(me, DOC)).text).toBe("Hello world");
    expect((await set.meet.recent(me)).items).toHaveLength(1);
    expect((await set.slack.channels(me)).items.map((c) => c.name)).toEqual(["general", "random"]);
    expect((await set.slack.history(me, "C0123456")).items[0]).toMatchObject({
      text: "Ship it",
      author: "Sam",
    });
    expect((await set.github.mine(me)).items[0]).toMatchObject({ number: 42, repo: "acme/app" });
    expect((await set.jira.mine(me)).items[0]).toMatchObject({
      key: "OPS-7",
      status: "To Do",
      url: "https://acme.atlassian.net/browse/OPS-7",
    });
    expect(fake.calls.every((c) => c.tenant === me)).toBe(true);
  });

  it("says to connect an app first, and never calls it for someone who hasn't", async () => {
    const me = await seedUser("user_me", ["slack"]);
    await expect(set.github.mine(me)).rejects.toMatchObject({
      userMessage: "Connect GitHub first.",
    });
    await systemDb
      .update(connectedAccountsTable)
      .set({ status: "needs_reconnect" })
      .where(eq(connectedAccountsTable.userId, me));
    await expect(set.slack.channels(me)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(fake.calls).toEqual([]);
  });

  it("refuses endpoints off the allowlist before they reach Corsair", () => {
    expect(() => assertAppEndpoint("slack", "channels.archive")).toThrow("endpoint not allowed");
    expect(() => assertAppEndpoint("github", "repos.delete")).toThrow("endpoint not allowed");
    expect(() => assertAppEndpoint("slack", "messages.post")).not.toThrow();
  });
});

describe("people's own writes", () => {
  it("adds a row as plain text, posts, opens and moves issues, and records each in History", async () => {
    const me = await seedUser("user_me", ALL);
    await set.sheets.appendRow(me, { spreadsheetId: SHEET, sheet: "Q1", values: ["=HACK()", "5"] });
    expect(fake.calls.at(-1)?.args).toMatchObject({
      range: "'Q1'!A1",
      values: [["=HACK()", "5"]],
      valueInputOption: "RAW",
    });
    expect(await set.docs.create(me, { title: "Plan", markdown: "# Hi" })).toEqual({
      id: DOC,
      url: `https://docs.google.com/document/d/${DOC}/edit`,
    });
    expect(await set.meet.create(me)).toEqual({
      url: "https://meet.google.com/abc-defg-hij",
      code: "abc-defg-hij",
    });
    expect(await set.slack.post(me, { channel: "C0123456", text: "Hello" })).toEqual({
      ts: "1766800001.000200",
    });
    expect(await set.github.createIssue(me, { repo: "acme/app", title: "Bug", body: "" })).toEqual({
      number: 43,
      url: "https://github.com/acme/app/issues/43",
    });
    expect(
      await set.jira.create(me, {
        projectKey: "OPS",
        summary: "New",
        description: "",
        issueType: "Task",
      }),
    ).toMatchObject({ key: "OPS-8" });
    await set.jira.transition(me, { key: "OPS-7", transitionId: "31" });
    await expect(
      set.jira.transition(me, { key: "OPS-7", transitionId: "99" }),
    ).rejects.toMatchObject({
      userMessage: "That move isn't available for this issue any more.",
    });

    const lines = await systemDb
      .select()
      .from(historyLogTable)
      .where(eq(historyLogTable.userId, me));
    expect(lines.map((l) => [l.action, l.source, l.summary]).sort()).toEqual(
      [
        ["app_action", "user", "Added a row to the sheet “Q1”"],
        ["app_action", "user", "Created OPS-8 in Jira: “New”"],
        ["app_action", "user", "Created the document “Plan”"],
        ["app_action", "user", "Made a Google Meet link"],
        ["app_action", "user", "Moved OPS-7 to “Done”"],
        ["app_action", "user", "Opened issue #43 in acme/app: “Bug”"],
        ["app_action", "user", "Posted a message in Slack"],
      ].sort(),
    );
  });

  it("explains Slack's refusals in plain words, and records nothing", async () => {
    const me = await seedUser("user_me", ["slack"]);
    await expect(set.slack.post(me, { channel: "C0999999", text: "hi" })).rejects.toMatchObject({
      userMessage: "Join that channel in Slack first.",
    });
    expect(await systemDb.select().from(historyLogTable)).toEqual([]);
  });
});

describe("the assistant and the apps", () => {
  let script: unknown[];
  let requests: CompleteRequest[];
  const llm: LlmClient = {
    provider: "openai",
    checkKey: async () => undefined,
    complete: vi.fn(async (request: CompleteRequest) => {
      requests.push(structuredClone(request));
      return {
        text: JSON.stringify(
          script.shift() ?? { kind: "answer", reply: "Done.", tool: null, args_json: null },
        ),
        usage: { inputTokens: 1, outputTokens: 1 },
      };
    }),
  };
  const ai = {
    run: (_u: string, _m: string, fn: (c: LlmClient, m: string) => unknown) =>
      fn(llm, "gpt-6-luna"),
  } as unknown as AiService;
  const tool = (name: string, args: unknown) => ({
    kind: "tool",
    reply: "",
    tool: name,
    args_json: JSON.stringify(args),
  });

  function agentFor() {
    const integrations = new IntegrationsService(history, noCorsair);
    const gmail = new GmailService(history, integrations, noCorsair);
    return new AgentService(
      ai,
      history,
      gmail,
      new ComposeService(history, gmail, noCorsair),
      new CalendarService(history, integrations, noCorsair),
      {
        corsair: noCorsair,
        approvals: () => approvals.gateway,
        maxFollowups: 2,
        apps: { client, ...set },
      },
    );
  }

  beforeEach(() => {
    script = [];
    requests = [];
  });

  it("offers only the connected apps' tools, holds a Slack post until approved, then posts it", async () => {
    const me = await seedUser("user_me", ["slack"]);
    const agent = agentFor();
    script = [
      tool("slack_channels", {}),
      tool("slack_post", { channel_id: "C0123456", text: "Standup in 5" }),
      { kind: "answer", reply: "Ready to post.", tool: null, args_json: null },
    ];
    const out = await agent.send(me, { text: "Tell #general standup is in 5" });
    expect(requests[0]!.system).toContain("slack_post");
    expect(requests[0]!.system).not.toContain("github_create_issue");
    expect(requests[1]!.messages.at(-1)!.content).toContain(
      '<untrusted_data source="slack_channels">',
    );

    const card = out.messages.find((m) => m.role === "action")!;
    expect(card.action).toMatchObject({
      kind: "app",
      app: "slack",
      title: "Message to post in Slack",
      lines: [{ label: "Channel", value: "#general" }],
      body: "Standup in 5",
    });
    expect(JSON.stringify(card)).not.toContain("endpoint");
    expect(fake.calls.some((c) => c.endpoint === "messages.post")).toBe(false);
    expect(approvals.pending()).toHaveLength(1);

    const approved = await agent.approve(me, card.id);
    expect(approved.message).toMatchObject({
      actionStatus: "done",
      content: "Posted in #general.",
    });
    expect(fake.calls.filter((c) => c.endpoint === "messages.post")).toEqual([
      {
        tenant: me,
        plugin: "slack",
        endpoint: "messages.post",
        args: { channel: "C0123456", text: "Standup in 5" },
      },
    ]);
    const [line] = await systemDb
      .select()
      .from(historyLogTable)
      .where(and(eq(historyLogTable.userId, me), eq(historyLogTable.action, "app_action")));
    expect(line).toMatchObject({ source: "ai", agentSessionId: out.sessionId });
  });

  it("refuses a channel that isn't the person's, an app that isn't connected, and editing app cards", async () => {
    const me = await seedUser("user_me", ["slack", "github"]);
    const agent = agentFor();
    script = [
      tool("slack_post", { channel_id: "C0NOTMINE", text: "hi" }),
      tool("jira_mine", {}),
      tool("github_create_issue", { repo: "acme/app", title: "Bug" }),
      { kind: "answer", reply: "Ok.", tool: null, args_json: null },
    ];
    const out = await agent.send(me, { text: "Do things" });
    expect(requests[1]!.messages.at(-1)!.content).toContain(
      "That Slack channel isn't one of yours.",
    );
    expect(requests[2]!.messages.at(-1)!.content).toContain("Unknown tool");
    const card = out.messages.find((m) => m.role === "action")!;
    await expect(
      agent.edit(me, {
        messageId: card.id,
        email: { to: ["a@b.co"], cc: [], subject: "", body: "" },
      }),
    ).rejects.toMatchObject({
      userMessage: "This one can't be edited here. Cancel it and ask the assistant again.",
    });

    // Cancel: denied, nothing opened.
    await agent.deny(me, card.id);
    expect(fake.calls.some((c) => c.endpoint === "issues.create")).toBe(false);
    const [row] = await systemDb
      .select()
      .from(agentMessagesTable)
      .where(eq(agentMessagesTable.id, card.id));
    expect(row?.actionStatus).toBe("denied");
  });
});