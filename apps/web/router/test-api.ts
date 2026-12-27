/**
 * Fake tRPC API for tests. No app imports on purpose: `vi.mock("~/trpc/client")`
 * factories import this file, and anything that imported the app here would loop.
 */
import { vi } from "vitest";
import type { RouterInputs, RouterOutputs } from "@repo/trpc/client";
import type { DashboardSummary } from "~/lib/dashboard-types";
import type { Conversation, ConversationPage, MailThread, MailView } from "~/hooks/api/gmail";
import type { IntegrationsOverview } from "~/hooks/api/integrations";
import type { RouterContext } from "./context";

export function fakeSummary(overrides: Partial<DashboardSummary> = {}): DashboardSummary {
  return {
    onboarding: { checklistDismissed: false },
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

type FakeApp = IntegrationsOverview["apps"][number];
const APP_NAMES: Record<FakeApp["provider"], string> = {
  gmail: "Gmail",
  google_calendar: "Google Calendar",
  google_meet: "Google Meet",
  google_drive: "Google Drive",
  google_sheets: "Google Sheets",
  google_docs: "Google Docs",
  slack: "Slack",
  github: "GitHub",
  jira: "Jira",
};

/** integrations.list: every app not connected, unless overridden per provider. */
export function fakeIntegrations(
  apps: Partial<Record<FakeApp["provider"], Partial<FakeApp>>> = {},
  configured = true,
): IntegrationsOverview {
  return {
    configured,
    apps: (Object.keys(APP_NAMES) as FakeApp["provider"][]).map((provider) => ({
      provider,
      name: APP_NAMES[provider],
      available: true,
      status: "not_connected" as const,
      accountEmail: null,
      connectedAt: null,
      errorMessage: null,
      ...apps[provider],
    })),
  };
}

// ── Gmail ───────────────────────────────────────────────────────────────────

let convSeq = 0;
/** One conversation in the inbox (unread, from Asha) unless overridden. */
export function fakeConversation(overrides: Partial<Conversation> = {}): Conversation {
  convSeq += 1;
  const n = String(convSeq).padStart(12, "0");
  return {
    id: `8f1d6c2e-0000-4000-8000-${n}`,
    threadId: `thread${convSeq}`,
    fromName: "Asha Rao",
    fromEmail: "asha@example.com",
    subject: `Subject ${convSeq}`,
    snippet: `Snippet ${convSeq}`,
    receivedAt: new Date(Date.now() - convSeq * 60_000).toISOString(),
    isUnread: true,
    isStarred: false,
    hasAttachments: false,
    labelIds: ["INBOX", "UNREAD"],
    messageCount: 1,
    priority: null,
    ...overrides,
  };
}

/** Test mailbox: conversations + sync state; the fake gmail.* calls read and change it. */
export const mail = {
  conversations: [] as Conversation[],
  sync: { connected: true, importing: false, lastSyncedAt: null as string | null },
  threads: new Map<string, MailThread>(),
};

export function setMailbox(conversations: Conversation[], sync: Partial<typeof mail.sync> = {}) {
  mail.conversations = conversations;
  mail.sync = { connected: true, importing: false, lastSyncedAt: null, ...sync };
  mail.threads.clear();
}

function inView(view: MailView, c: Conversation): boolean {
  const has = (l: string) => c.labelIds.includes(l);
  const inbox = has("INBOX") && !has("TRASH");
  switch (view) {
    case "inbox":
      return inbox;
    case "unread":
      return inbox && c.isUnread;
    case "starred":
      return c.isStarred && !has("TRASH");
    case "urgent":
    case "important":
      return inbox && c.priority === view;
    case "sent":
      return has("SENT");
    case "archive":
      return !has("INBOX") && !has("TRASH") && !has("SENT");
    case "trash":
      return has("TRASH");
  }
}

function threadFor(threadId: string): MailThread {
  const existing = mail.threads.get(threadId);
  if (existing) return existing;
  const c = mail.conversations.find((x) => x.threadId === threadId);
  if (!c)
    throw Object.assign(new Error("That conversation isn't in your mail any more."), {
      data: { httpStatus: 404 },
    });
  return {
    threadId,
    subject: c.subject,
    isStarred: c.isStarred,
    isArchived: !c.labelIds.includes("INBOX"),
    isTrashed: c.labelIds.includes("TRASH"),
    isUnread: c.isUnread,
    labelIds: c.labelIds,
    priority: c.priority,
    offline: false,
    messages: [
      {
        id: c.id,
        externalId: `m-${threadId}`,
        fromName: c.fromName,
        fromEmail: c.fromEmail,
        to: [{ name: "Priya", email: "priya@example.com" }],
        cc: [],
        receivedAt: c.receivedAt,
        bodyText: `Full body of ${c.subject}`,
        isUnread: c.isUnread,
        attachments: [],
      },
    ],
  };
}

function update(threadIds: string[], change: (c: Conversation) => Conversation) {
  mail.conversations = mail.conversations.map((c) =>
    threadIds.includes(c.threadId) ? change(c) : c,
  );
  for (const id of threadIds) mail.threads.delete(id);
  return { count: threadIds.length };
}
const withLabel = (c: Conversation, label: string, on: boolean) => ({
  ...c,
  labelIds: on ? [...new Set([...c.labelIds, label])] : c.labelIds.filter((l) => l !== label),
});

/** A fake gmail.* mutation: asks api.gmailAction first (tests can make it fail), then changes the mailbox. */
function change<T extends object = object>(
  kind: string,
  apply: (c: Conversation, input: { threadIds: string[] } & T) => Conversation,
) {
  return {
    mutate: async (input: { threadIds: string[] } & T) => {
      await api.gmailAction(kind, input);
      return update(input.threadIds, (c) => apply(c, input));
    },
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

// ── calendar ───────────────────────────────────────────────────────────────

type CalendarRange = RouterOutputs["calendar"]["range"];
type CalendarEvent = CalendarRange["events"][number];
type CalendarEventDetail = RouterOutputs["calendar"]["event"];
type CalendarPreferences = RouterOutputs["calendar"]["preferences"];

let eventSeq = 0;
/** One event for calendar tests (a 30-minute meeting you organise, unless overridden). */
export function fakeEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  eventSeq += 1;
  return {
    id: `7c0e5a10-0000-4000-8000-${String(eventSeq).padStart(12, "0")}`,
    title: `Event ${eventSeq}`,
    startAt: "2026-12-24T09:00:00.000Z",
    endAt: "2026-12-24T09:30:00.000Z",
    allDay: false,
    location: "",
    meetUrl: null,
    htmlLink: null,
    status: "confirmed",
    myResponse: "accepted",
    isOrganizer: true,
    attendeeCount: 0,
    recurring: false,
    ...overrides,
  };
}

/** What calendar.range, calendar.event and calendar.preferences answer in tests. */
export const calendar = {
  events: [] as CalendarEvent[],
  details: new Map<string, Partial<CalendarEventDetail>>(),
  sync: { connected: true, importing: false, lastSyncedAt: null } as CalendarRange["sync"],
  preferences: { view: "week", weekStartsOn: 1 } as CalendarPreferences,
};

export function setCalendar(
  events: CalendarEvent[],
  options: {
    sync?: Partial<CalendarRange["sync"]>;
    preferences?: Partial<CalendarPreferences>;
    details?: Record<string, Partial<CalendarEventDetail>>;
  } = {},
) {
  calendar.events = events;
  calendar.sync = { connected: true, importing: false, lastSyncedAt: null, ...options.sync };
  calendar.preferences = { view: "week", weekStartsOn: 1, ...options.preferences };
  calendar.details = new Map(Object.entries(options.details ?? {}));
}

const calendarDefaults = {
  calendarRange: async (input: { from: string; to: string }): Promise<CalendarRange> => ({
    events: calendar.events.filter(
      (e) => e.allDay || (e.startAt < input.to && e.endAt > input.from),
    ),
    sync: calendar.sync,
  }),
  calendarEvent: async (input: { id: string }): Promise<CalendarEventDetail> => {
    const event = calendar.events.find((e) => e.id === input.id);
    if (!event) throw new Error("not found");
    return {
      ...event,
      description: null,
      attendees: [],
      organizerEmail: null,
      timezone: null,
      ...calendar.details.get(input.id),
    };
  },
  calendarSync: async () => ({
    changed: 0,
    importStarted: false,
    sync: calendar.sync,
  }),
  calendarPreferences: async () => calendar.preferences,
  setCalendarView: async (input: { view: "week" | "month" }) => {
    calendar.preferences = { ...calendar.preferences, view: input.view };
    return { view: input.view };
  },
  createEvent: async (fields: EventFieldsIn): Promise<RouterOutputs["calendar"]["createEvent"]> => {
    const event = fakeEvent(eventFromFields(fields));
    calendar.events = [...calendar.events, event];
    return { event, invited: fields.guests?.length ?? 0 };
  },
  updateEvent: async (input: {
    id: string;
    fields: EventFieldsIn;
  }): Promise<RouterOutputs["calendar"]["updateEvent"]> => {
    const old = calendar.events.find((e) => e.id === input.id);
    if (!old) throw new Error("not found");
    const event = { ...old, ...eventFromFields(input.fields) };
    calendar.events = calendar.events.map((e) => (e.id === input.id ? event : e));
    return { event, before: fieldsFromEvent(old), notified: input.fields.guests?.length ?? 0 };
  },
  deleteEvent: async (input: {
    id: string;
    timeZone?: string;
  }): Promise<RouterOutputs["calendar"]["deleteEvent"]> => {
    const old = calendar.events.find((e) => e.id === input.id);
    if (!old) throw new Error("not found");
    calendar.events = calendar.events.filter((e) => e.id !== input.id);
    return { deleted: fieldsFromEvent(old), notified: old.isOrganizer ? old.attendeeCount : 0 };
  },
};

type EventFieldsIn = RouterInputs["calendar"]["createEvent"];

function eventFromFields(fields: EventFieldsIn): Partial<CalendarEvent> {
  const allDay = fields.allDay === true;
  const next = (key: string) => {
    const d = new Date(`${key}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString();
  };
  return {
    title: fields.title ?? "",
    allDay,
    startAt: allDay ? `${fields.startDate}T00:00:00.000Z` : new Date(fields.startAt!).toISOString(),
    endAt: allDay ? next(fields.endDate!) : new Date(fields.endAt!).toISOString(),
    location: fields.location ?? "",
    meetUrl: fields.meet ? "https://meet.google.com/new-meet" : null,
    attendeeCount: fields.guests?.length ?? 0,
  };
}

function fieldsFromEvent(e: CalendarEvent) {
  return {
    title: e.title,
    allDay: e.allDay,
    startAt: e.startAt,
    endAt: e.endAt,
    timeZone: "UTC",
    location: e.location,
    description: "",
    guests: [] as string[],
    meet: e.meetUrl !== null,
  };
}

/** The fake API the current test renders against (read by the mocked hooks). */
type ComposeState = RouterOutputs["gmail"]["openDraft"];
type ComposeFields = RouterInputs["gmail"]["send"];

/** What composeContext gives back in tests: a reply to Asha's "Budget for March". */
export function fakeComposeState(overrides: Partial<ComposeState> = {}): ComposeState {
  const mode = overrides.mode ?? "reply";
  return {
    draftId: null,
    mode,
    threading:
      mode === "forward"
        ? null
        : { threadId: "t_budget", inReplyTo: "<m1@mail.test>", references: ["<m1@mail.test>"] },
    to: mode === "forward" ? [] : [{ email: "asha@example.com", name: "Asha Rao" }],
    cc: mode === "replyAll" ? [{ email: "karan@example.com", name: "Karan" }] : [],
    bcc: [],
    subject: mode === "forward" ? "Fwd: Budget for March" : "Re: Budget for March",
    body: "\n\nOn 21 Dec 2026, 10:00, Asha Rao <asha@example.com> wrote:\n> Full body",
    attachments:
      mode === "forward"
        ? [
            {
              id: "0b3f8a5e-0000-4000-8000-000000000001",
              filename: "budget.pdf",
              mimeType: "application/pdf",
              size: 48_213,
            },
          ]
        : [],
    leftOut: mode === "forward" ? ["video.mov"] : [],
    ...overrides,
  };
}

const composeDefaults = {
  composeContext: async (input: { mode: "reply" | "replyAll" | "forward"; messageId: string }) =>
    fakeComposeState({ mode: input.mode }),
  saveDraft: async (fields: ComposeFields) => ({ draftId: fields.draftId ?? "r-draft-1" }),
  drafts: async () => ({
    items: [] as RouterOutputs["gmail"]["drafts"]["items"],
  }),
  openDraft: async (input: { draftId: string }) =>
    fakeComposeState({ draftId: input.draftId, mode: "new", threading: null }),
  discardDraft: async () => ({ count: 1 }),
  removeUploads: async (input: { ids: string[] }) => ({ count: input.ids.length }),
  send: async (fields: ComposeFields) => ({
    actionId: "6a1f0c2e-0000-4000-8000-0000000000ac",
    draftId: fields.draftId ?? "r-draft-1",
    sendAt: new Date(Date.now() + 10_000).toISOString(),
    undoSeconds: 10,
  }),
  cancelSend: async () => ({ draftId: "r-draft-1" }),
  sendStatus: async () => ({
    status: "done" as "pending" | "running" | "done" | "cancelled" | "failed",
    message: null as string | null,
  }),
  createLabel: async (input: { name: string }) => ({ id: "Label_9", name: input.name, unread: 0 }),
};

// ── ai keys ────────────────────────────────────────────────────────────────

type AiProviders = RouterOutputs["ai"]["providers"];
type AiProviderInfo = AiProviders["providers"][number];
type AiProviderId = AiProviderInfo["id"];

/** ai.providers as a Free person with no key sees it, unless changed per test. */
export function fakeAiProviders(
  keys: Partial<Record<AiProviderId, AiProviderInfo["key"]>> = {},
  plan: "free" | "pro" = "free",
): AiProviders {
  const providers: AiProviderInfo[] = [
    {
      id: "openai",
      displayName: "OpenAI",
      consoleUrl: "https://platform.openai.com/api-keys",
      keyPrefix: "sk-",
      requiredPlan: "free",
      locked: false,
      models: [
        { id: "gpt-6-luna", label: "GPT-6 Luna", tier: "standard" },
        { id: "gpt-6-sol", label: "GPT-6 Sol", tier: "large" },
      ],
      key: keys.openai ?? null,
    },
    {
      id: "gemini",
      displayName: "Google Gemini",
      consoleUrl: "https://aistudio.google.com/apikey",
      keyPrefix: "AIza",
      requiredPlan: "pro",
      locked: plan !== "pro",
      models: [
        { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", tier: "standard" },
        { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", tier: "large" },
      ],
      key: keys.gemini ?? null,
    },
    {
      id: "anthropic",
      displayName: "Anthropic (Claude)",
      consoleUrl: "https://console.anthropic.com/settings/keys",
      keyPrefix: "sk-ant-",
      requiredPlan: "pro",
      locked: plan !== "pro",
      models: [
        { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", tier: "standard" },
        { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", tier: "large" },
      ],
      key: keys.anthropic ?? null,
    },
  ];
  const own = providers.find((p) => p.key);
  return {
    providers,
    status: own
      ? {
          plan,
          available: true,
          source: "own",
          provider: own.id,
          model: own.key!.model,
          reason: null,
          chat: null,
        }
      : {
          plan,
          available: false,
          source: null,
          provider: null,
          model: null,
          reason: "add_key",
          chat: null,
        },
  };
}

/** The fake server's AI keys: saving and removing change what ai.providers answers. */
export const ai = { state: fakeAiProviders() };

const aiDefaults = {
  aiProviders: async (): Promise<AiProviders> => ai.state,
  aiCheckKey: async () => ({ ok: true as const }),
  aiSaveKey: async (input: { provider: AiProviderId; key: string }) => {
    const p = ai.state.providers.find((x) => x.id === input.provider)!;
    const info = {
      last4: input.key.slice(-4),
      model: p.models[0]!.id,
      createdAt: "2026-12-25T06:00:00.000Z",
      lastUsedAt: null,
    };
    ai.state = fakeAiProviders({ [input.provider]: info }, ai.state.status.plan);
    return info;
  },
  aiRemoveKey: async (input: { provider: AiProviderId }) => {
    const removed = ai.state.providers.some((p) => p.id === input.provider && p.key);
    ai.state = fakeAiProviders({}, ai.state.status.plan);
    return { removed };
  },
  aiSetModel: async (input: { provider: AiProviderId; model: string }) => {
    const p = ai.state.providers.find((x) => x.id === input.provider)!;
    const info = { ...p.key!, model: input.model };
    ai.state = fakeAiProviders({ [input.provider]: info }, ai.state.status.plan);
    return info;
  },
};

// ── the assistant ──────────────────────────────────────────────────────────

type AgentSessionOut = RouterOutputs["ai"]["session"];
type AgentMessageOut = AgentSessionOut["messages"][number];

let agentSeq = 0;
/** One message for assistant tests. */
export function fakeAgentMessage(overrides: Partial<AgentMessageOut> = {}): AgentMessageOut {
  agentSeq += 1;
  return {
    id: `8f1d6c2e-0000-4000-8000-${String(agentSeq).padStart(12, "0")}`,
    role: "assistant",
    content: "Sure.",
    createdAt: new Date(Date.UTC(2026, 11, 25, 6, 0, agentSeq)).toISOString(),
    action: null,
    actionStatus: null,
    error: null,
    ...overrides,
  };
}

export const SAMPLE_EMAIL_ACTION = {
  kind: "email" as const,
  to: ["sam@example.com"],
  cc: [],
  subject: "Agenda for tomorrow",
  body: "Hi Sam,\n1. Budget\n2. Hiring",
  inReplyTo: null,
  unfamiliar: [],
};
export const SAMPLE_EVENT_ACTION = {
  kind: "event" as const,
  title: "Call with Sam",
  allDay: false,
  start: "2026-12-26T04:30:00.000Z",
  end: "2026-12-26T05:00:00.000Z",
  timeZone: "Asia/Kolkata",
  location: "",
  description: "",
  guests: ["sam@example.com"],
  meet: true,
  unfamiliar: [],
};

// ── Phase 6 apps ────────────────────────────────────────────────────────────

type Out = RouterOutputs;
export const SAMPLE_APP_ACTION = {
  kind: "app" as const,
  app: "slack" as const,
  operation: "slack_post",
  title: "Message to post in Slack",
  lines: [{ label: "Channel", value: "#general" }],
  body: "Standup moves to 10:30 today.",
  unfamiliar: [],
};

const appsDefaults = {
  driveList: async (): Promise<Out["drive"]["list"]> => ({
    items: [
      {
        id: "f1",
        name: "Budget 2027",
        kind: "sheet",
        modifiedAt: "2026-12-24T10:00:00Z",
        url: "https://docs.google.com/spreadsheets/d/f1",
        owner: "Priya",
      },
      { id: "f2", name: "Odd link", kind: "file", modifiedAt: null, url: null, owner: null },
    ],
    nextPageToken: null,
  }),
  sheetsList: async (): Promise<Out["sheets"]["list"]> => ({
    items: [
      {
        id: "1AbCdEfGhIjKlMnOpQrStUv",
        name: "Budget 2027",
        modifiedAt: null,
        url: "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUv/edit",
      },
    ],
  }),
  sheetsTabs: async (): Promise<Out["sheets"]["tabs"]> => ({ tabs: ["Q1", "Q2"] }),
  sheetsRead: async (): Promise<Out["sheets"]["read"]> => ({
    rows: [
      ["Item", "Cost"],
      ["Pens", "3"],
    ],
    truncated: false,
  }),
  sheetsAppend: async (): Promise<Out["sheets"]["appendRow"]> => ({ updatedRange: "'Q1'!A3:B3" }),
  docsList: async (): Promise<Out["docs"]["list"]> => ({
    items: [
      {
        id: "1DocDocDocDocDocDocDoc",
        name: "Launch plan",
        modifiedAt: null,
        url: "https://docs.google.com/document/d/1DocDocDocDocDocDocDoc/edit",
      },
    ],
  }),
  docsRead: async (): Promise<Out["docs"]["read"]> => ({
    title: "Launch plan",
    text: "Ship on Monday.",
    truncated: false,
    wordCount: 3,
    url: "https://docs.google.com/document/d/1DocDocDocDocDocDocDoc/edit",
  }),
  docsCreate: async (): Promise<Out["docs"]["create"]> => ({
    id: "1NewNewNewNewNewNew",
    url: "https://docs.google.com/document/d/1NewNewNewNewNewNew/edit",
  }),
  meetRecent: async (): Promise<Out["meet"]["recent"]> => ({ items: [] }),
  meetCreate: async (): Promise<Out["meet"]["create"]> => ({
    url: "https://meet.google.com/abc-defg-hij",
    code: "abc-defg-hij",
  }),
  slackChannels: async (): Promise<Out["slack"]["channels"]> => ({
    items: [
      { id: "C0123456", name: "general", isPrivate: false, isMember: true },
      { id: "C0999999", name: "random", isPrivate: false, isMember: false },
    ],
  }),
  slackHistory: async (): Promise<Out["slack"]["history"]> => ({
    items: [{ ts: "1766800000.000100", text: "Ship it", author: "Sam", at: null }],
  }),
  slackPost: async (): Promise<Out["slack"]["post"]> => ({
    ts: "1766800001.000200",
  }),
  githubMine: async (): Promise<Out["github"]["mine"]> => ({
    items: [
      {
        id: "7",
        number: 42,
        title: "Fix login",
        repo: "acme/app",
        url: "https://github.com/acme/app/issues/42",
        isPullRequest: false,
        updatedAt: null,
      },
    ],
  }),
  githubCreate: async (): Promise<Out["github"]["createIssue"]> => ({
    number: 43,
    url: "https://github.com/acme/app/issues/43",
  }),
  jiraMine: async (): Promise<Out["jira"]["mine"]> => ({
    items: [
      {
        key: "OPS-7",
        summary: "Rotate keys",
        status: "To Do",
        project: "Ops",
        priority: null,
        url: "https://acme.atlassian.net/browse/OPS-7",
      },
    ],
  }),
  jiraProjects: async (): Promise<Out["jira"]["projects"]> => ({
    items: [{ key: "OPS", name: "Ops" }],
  }),
  jiraTransitions: async (): Promise<Out["jira"]["transitions"]> => ({
    items: [{ id: "31", name: "Done" }],
  }),
  jiraCreate: async (): Promise<Out["jira"]["create"]> => ({
    key: "OPS-8",
    url: null,
  }),
  jiraTransition: async (): Promise<Out["jira"]["transition"]> => ({ ok: true as const }),
};

// ── Phase 7: history, settings, requests, billing, overview ───────────────────

type HistoryOut = Out["history"]["list"]["items"][number];
let historySeq = 0;
export function fakeHistoryItem(overrides: Partial<HistoryOut> = {}): HistoryOut {
  historySeq += 1;
  return {
    id: `8f1d6c2e-0000-4000-8000-${String(900 + historySeq).padStart(12, "0")}`,
    action: "email_archived",
    category: "mail",
    source: "user",
    summary: "Archived 2 conversations",
    createdAt: new Date(Date.UTC(2026, 11, 25, 9, 0, historySeq)).toISOString(),
    details: [{ label: "Conversations", value: "2" }],
    canUndo: true,
    undoWarning: null,
    undoneAt: null,
    agentSessionId: null,
    ...overrides,
  };
}

export const phase7 = {
  history: [] as HistoryOut[],
  settings: {
    theme: "system",
    defaultCalendarView: "week",
    weekStartsOn: 1,
    timeZone: "Asia/Kolkata",
    timeZoneAuto: true,
    undoSendSeconds: 10,
    shortcutsEnabled: true,
  } as Out["settings"]["get"],
  requests: [] as Out["featureRequests"]["list"]["items"],
  billing: null as Out["billing"]["overview"] | null,
};

export function fakeBilling(overrides: Partial<Out["billing"]["overview"]> = {}) {
  return {
    plan: "free",
    configured: true,
    plans: [
      {
        plan: "free",
        price: 0,
        currency: "INR",
        aiChatPerDay: 0,
        aiClassifyPerDay: 0,
        aiEmbedPerDay: 0,
      },
      {
        plan: "pro",
        price: 49900,
        currency: "INR",
        aiChatPerDay: 200,
        aiClassifyPerDay: 2000,
        aiEmbedPerDay: 5000,
      },
    ],
    usageToday: { chat: 0, classify: 0, embed: 0 },
    subscription: null,
    payments: [],
    ...overrides,
  } as Out["billing"]["overview"];
}

const phase7Defaults = {
  historyList: async (input: RouterInputs["history"]["list"]): Promise<Out["history"]["list"]> => {
    const items = phase7.history.filter(
      (h) =>
        (!input.categories?.length || input.categories.includes(h.category)) &&
        (!input.source || h.source === input.source),
    );
    return { items, nextCursor: null };
  },
  historyStats: async (): Promise<Out["history"]["stats"]> => ({
    timeZone: "Asia/Kolkata",
    days: [
      { date: "2026-12-24", mail: 0, calendar: 0, assistant: 0, apps: 0, account: 0 },
      { date: "2026-12-25", mail: 3, calendar: 1, assistant: 2, apps: 0, account: 0 },
    ],
    totals: { you: 4, assistant: 2 },
  }),
  historyUndo: async (input: { id: string }): Promise<Out["history"]["undo"]> => {
    const item = phase7.history.find((h) => h.id === input.id);
    if (item) {
      item.undoneAt = new Date().toISOString();
      item.canUndo = false;
    }
    return { message: `Undone: ${item?.summary ?? ""}` };
  },
  settingsGet: async (): Promise<Out["settings"]["get"]> => ({ ...phase7.settings }),
  settingsUpdate: async (
    input: RouterInputs["settings"]["update"],
  ): Promise<Out["settings"]["get"]> => {
    phase7.settings = { ...phase7.settings, ...input } as Out["settings"]["get"];
    return { ...phase7.settings };
  },
  requestsList: async (): Promise<Out["featureRequests"]["list"]> => ({
    items: phase7.requests.map((r) => ({ ...r })),
    hasMore: false,
  }),
  requestsCreate: async (
    input: RouterInputs["featureRequests"]["create"],
  ): Promise<Out["featureRequests"]["create"]> => {
    const saved = {
      id: `8f1d6c2e-0000-4000-8000-${String(700 + phase7.requests.length).padStart(12, "0")}`,
      title: input.title,
      details: input.details ?? "",
      type: input.type ?? "feature",
      status: "open" as const,
      votes: 0,
      author: "You",
      mine: true,
      voted: false,
      createdAt: new Date().toISOString(),
    };
    phase7.requests.unshift(saved);
    return saved;
  },
  requestsVote: async (input: { id: string; on: boolean }) => {
    const r = phase7.requests.find((x) => x.id === input.id)!;
    if (r.voted !== input.on) r.votes += input.on ? 1 : -1;
    r.voted = input.on;
    return { votes: r.votes, voted: r.voted };
  },
  requestsSetStatus: async (input: RouterInputs["featureRequests"]["setStatus"]) => {
    const r = phase7.requests.find((x) => x.id === input.id);
    if (r) r.status = input.status;
    return { ok: true as const };
  },
  billingOverview: async (): Promise<Out["billing"]["overview"]> => phase7.billing ?? fakeBilling(),
  billingStart: async (): Promise<Out["billing"]["startCheckout"]> => ({
    subscriptionId: "sub_TEST1",
    keyId: "rzp_test_ABC123",
    name: "OneDesk",
    description: "OneDesk Pro, monthly",
    prefill: { email: "priya@example.com", name: "Priya Shah" },
  }),
  billingConfirm: async (): Promise<Out["billing"]["confirmCheckout"]> => ({
    status: "activating",
  }),
  billingCancel: async (): Promise<Out["billing"]["cancel"]> => ({
    currentPeriodEnd: "2027-01-25T00:00:00.000Z",
  }),
  dashboardOverview: async (): Promise<Out["dashboard"]["overview"]> => ({
    missedMail: [],
    incoming: [],
    upcoming: [],
    missedMeetings: [],
  }),
  deleteAccount: async () => ({ ok: true as const }),
};

/** The fake server's conversations. */
export const assistant = {
  sessions: new Map<string, AgentSessionOut>(),
};

const SESSION_ID = "5e551000-0000-4000-8000-000000000001";

const assistantDefaults = {
  aiSessions: async (): Promise<RouterOutputs["ai"]["sessions"]> => ({
    items: [...assistant.sessions.values()].map((s) => ({
      id: s.id,
      title: s.title,
      updatedAt: "2026-12-25T06:00:00.000Z",
      pending: s.messages.filter((m) => m.actionStatus === "pending").length,
    })),
  }),
  aiSession: async (input: { id: string }): Promise<AgentSessionOut> => {
    const s = assistant.sessions.get(input.id);
    if (!s)
      throw Object.assign(new Error("Not found."), {
        name: "TRPCClientError",
        data: { httpStatus: 404 },
      });
    return structuredClone(s);
  },
  aiRecentActions: async (): Promise<RouterOutputs["ai"]["recentActions"]> => ({ items: [] }),
  /** Answers "Sure." in a new or the given conversation. */
  aiSend: async (input: {
    sessionId?: string;
    text: string;
  }): Promise<RouterOutputs["ai"]["send"]> => {
    const id = input.sessionId ?? SESSION_ID;
    const session = assistant.sessions.get(id) ?? {
      id,
      title: input.text.slice(0, 60),
      messages: [],
      questionsLeft: 2,
    };
    const added = [
      fakeAgentMessage({ role: "user", content: input.text }),
      fakeAgentMessage({ role: "assistant", content: "Sure." }),
    ];
    session.messages.push(...added);
    assistant.sessions.set(id, session);
    return { sessionId: id, messages: added };
  },
  aiApprove: async (input: { messageId: string }) => decideFake(input.messageId, "done"),
  aiDeny: async (input: { messageId: string }) => decideFake(input.messageId, "denied"),
  aiEdit: async (input: {
    messageId: string;
    email?: { to: string[]; cc: string[]; subject: string; body: string };
  }) => {
    const m = findFake(input.messageId);
    if (input.email && m.action?.kind === "email") m.action = { ...m.action, ...input.email };
    return { message: structuredClone(m) };
  },
  aiDeleteSession: async (input: { id: string }) => ({
    deleted: assistant.sessions.delete(input.id),
  }),
  setPriority: async (input: {
    threadId: string;
    level: "urgent" | "important" | "normal" | "low";
  }) => ({
    level: input.level,
    count: 1,
  }),
};

function findFake(messageId: string): AgentMessageOut {
  for (const s of assistant.sessions.values()) {
    const m = s.messages.find((x) => x.id === messageId);
    if (m) return m;
  }
  throw new Error("no such message");
}

function decideFake(messageId: string, status: "done" | "denied") {
  const m = findFake(messageId);
  m.actionStatus = status;
  if (status === "done") {
    m.content =
      m.action?.kind === "email" ? `Sent to ${m.action.to.join(", ")}.` : "Added to your calendar.";
  }
  return { message: structuredClone(m) };
}

/** Puts a conversation with these messages on the fake server. */
export function setConversation(
  messages: AgentMessageOut[],
  id = SESSION_ID,
  title = "Plan the week",
) {
  assistant.sessions.set(id, { id, title, messages, questionsLeft: 2 });
  return id;
}

type SearchOut = RouterOutputs["search"]["query"];
type RealtimeTopic =
  RouterOutputs["realtime"]["events"] extends AsyncIterable<infer T>
    ? T extends { topic: infer Topic }
      ? Topic
      : never
    : never;
type SubscriptionCallbacks = {
  onStarted?: () => void;
  onData?: (data: { topic: RealtimeTopic }) => void;
  onError?: (error: unknown) => void;
  onComplete?: () => void;
};

/** Phase 8 fake state: open live streams, and text the assistant "writes" before replying. */
export const phase8 = {
  listeners: new Set<SubscriptionCallbacks>(),
  /** Pieces of the reply streamed before the finished messages arrive. */
  streamChunks: [] as string[],
};

/** The server says `topic` changed, to every open stream (T8.3). */
export function emitRealtime(topic: RealtimeTopic) {
  for (const l of phase8.listeners) l.onData?.({ topic });
}

/** The server ends every open stream (e.g. the sign-in token expired). */
export function endRealtime() {
  for (const l of [...phase8.listeners]) l.onComplete?.();
}

const phase8Defaults = {
  realtimeReconcile: async (): Promise<RouterOutputs["realtime"]["reconcile"]> => ({
    queued: true,
  }),
  searchQuery: async (): Promise<SearchOut> => ({
    results: [],
    notes: [],
    tookMs: 12,
  }),
};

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
  integrations: vi.fn(async () => fakeIntegrations()),
  createConnectLink: vi.fn<
    (input: { provider: string; returnTo?: string }) => Promise<{ connectUrl: string }>
  >(async () => ({ connectUrl: "https://hub.corsair.test/connect/abc" })),
  finishConnect: vi.fn(async () => ({
    returnTo: "http://localhost:3000/app/integrations",
    provider: null as FakeApp["provider"] | null,
    status: null as FakeApp["status"] | null,
  })),
  disconnect: vi.fn<(input: { provider: string }) => Promise<{ ok: true }>>(async () => ({
    ok: true as const,
  })),
  dismissChecklist: vi.fn(async () => ({ ok: true as const })),
  gmailList: vi.fn(
    async (input: {
      view?: MailView;
      limit?: number;
      cursor?: string;
    }): Promise<ConversationPage> => {
      const all = mail.conversations.filter((c) => inView(input.view ?? "inbox", c));
      const start = input.cursor ? Number(input.cursor) : 0;
      const limit = input.limit ?? 50;
      return {
        items: all.slice(start, start + limit),
        nextCursor: start + limit < all.length ? String(start + limit) : null,
        sync: mail.sync,
      };
    },
  ),
  gmailThread: vi.fn(async (input: { threadId: string }) => threadFor(input.threadId)),
  gmailLabels: vi.fn(async () => [{ id: "Label_1", name: "Clients", unread: 0 }]),
  gmailSync: vi.fn(async () => ({ changed: 0, importStarted: false, sync: mail.sync })),
  gmailAction: vi.fn<(kind: string, input: Record<string, unknown>) => Promise<{ count: number }>>(
    async () => ({ count: 1 }),
  ),
  touch: vi.fn(async () => ({ ok: true as const })),
  syncTimeZone: vi.fn(async ({ timeZone }: { timeZone: string }) => ({ timeZone, changed: false })),
  composeContext: vi.fn(composeDefaults.composeContext),
  saveDraft: vi.fn(composeDefaults.saveDraft),
  drafts: vi.fn(composeDefaults.drafts),
  openDraft: vi.fn(composeDefaults.openDraft),
  discardDraft: vi.fn<
    (input: { draftId: string; attachmentIds: string[] }) => Promise<{ count: number }>
  >(composeDefaults.discardDraft),
  removeUploads: vi.fn(composeDefaults.removeUploads),
  send: vi.fn(composeDefaults.send),
  cancelSend: vi.fn<(input: { actionId: string }) => Promise<{ draftId: string }>>(
    composeDefaults.cancelSend,
  ),
  sendStatus: vi.fn<(input: { actionId: string }) => ReturnType<typeof composeDefaults.sendStatus>>(
    composeDefaults.sendStatus,
  ),
  createLabel: vi.fn(composeDefaults.createLabel),
  calendarRange: vi.fn(calendarDefaults.calendarRange),
  calendarEvent: vi.fn(calendarDefaults.calendarEvent),
  calendarSync: vi.fn<
    (input: { from: string; to: string }) => ReturnType<typeof calendarDefaults.calendarSync>
  >(calendarDefaults.calendarSync),
  calendarPreferences: vi.fn(calendarDefaults.calendarPreferences),
  setCalendarView: vi.fn(calendarDefaults.setCalendarView),
  createEvent: vi.fn(calendarDefaults.createEvent),
  updateEvent: vi.fn(calendarDefaults.updateEvent),
  deleteEvent: vi.fn(calendarDefaults.deleteEvent),
  aiProviders: vi.fn(aiDefaults.aiProviders),
  aiCheckKey: vi.fn<(input: { provider: AiProviderId; key: string }) => Promise<{ ok: true }>>(
    aiDefaults.aiCheckKey,
  ),
  aiSaveKey: vi.fn(aiDefaults.aiSaveKey),
  aiRemoveKey: vi.fn(aiDefaults.aiRemoveKey),
  aiSetModel: vi.fn(aiDefaults.aiSetModel),
  aiSessions: vi.fn(assistantDefaults.aiSessions),
  aiSession: vi.fn(assistantDefaults.aiSession),
  aiRecentActions: vi.fn(assistantDefaults.aiRecentActions),
  aiSend: vi.fn(assistantDefaults.aiSend),
  aiApprove: vi.fn(assistantDefaults.aiApprove),
  aiDeny: vi.fn(assistantDefaults.aiDeny),
  aiEdit: vi.fn(assistantDefaults.aiEdit),
  aiDeleteSession: vi.fn(assistantDefaults.aiDeleteSession),
  setPriority: vi.fn(assistantDefaults.setPriority),
  driveList: vi.fn<
    (input: RouterInputs["drive"]["list"]) => ReturnType<typeof appsDefaults.driveList>
  >(appsDefaults.driveList),
  sheetsList: vi.fn(appsDefaults.sheetsList),
  sheetsTabs: vi.fn(appsDefaults.sheetsTabs),
  sheetsRead: vi.fn(appsDefaults.sheetsRead),
  sheetsAppend: vi.fn<
    (input: RouterInputs["sheets"]["appendRow"]) => ReturnType<typeof appsDefaults.sheetsAppend>
  >(appsDefaults.sheetsAppend),
  docsList: vi.fn(appsDefaults.docsList),
  docsRead: vi.fn(appsDefaults.docsRead),
  docsCreate: vi.fn<
    (input: RouterInputs["docs"]["create"]) => ReturnType<typeof appsDefaults.docsCreate>
  >(appsDefaults.docsCreate),
  meetRecent: vi.fn(appsDefaults.meetRecent),
  meetCreate: vi.fn(appsDefaults.meetCreate),
  slackChannels: vi.fn(appsDefaults.slackChannels),
  slackHistory: vi.fn<
    (input: RouterInputs["slack"]["history"]) => ReturnType<typeof appsDefaults.slackHistory>
  >(appsDefaults.slackHistory),
  slackPost: vi.fn<
    (input: RouterInputs["slack"]["post"]) => ReturnType<typeof appsDefaults.slackPost>
  >(appsDefaults.slackPost),
  githubMine: vi.fn<
    (input: RouterInputs["github"]["mine"]) => ReturnType<typeof appsDefaults.githubMine>
  >(appsDefaults.githubMine),
  githubCreate: vi.fn<
    (input: RouterInputs["github"]["createIssue"]) => ReturnType<typeof appsDefaults.githubCreate>
  >(appsDefaults.githubCreate),
  jiraMine: vi.fn(appsDefaults.jiraMine),
  jiraProjects: vi.fn(appsDefaults.jiraProjects),
  jiraTransitions: vi.fn<
    (input: RouterInputs["jira"]["transitions"]) => ReturnType<typeof appsDefaults.jiraTransitions>
  >(appsDefaults.jiraTransitions),
  jiraCreate: vi.fn<
    (input: RouterInputs["jira"]["create"]) => ReturnType<typeof appsDefaults.jiraCreate>
  >(appsDefaults.jiraCreate),
  historyList: vi.fn(phase7Defaults.historyList),
  historyStats: vi.fn(phase7Defaults.historyStats),
  historyUndo: vi.fn(phase7Defaults.historyUndo),
  settingsGet: vi.fn(phase7Defaults.settingsGet),
  settingsUpdate: vi.fn(phase7Defaults.settingsUpdate),
  requestsList: vi.fn(phase7Defaults.requestsList),
  requestsCreate: vi.fn(phase7Defaults.requestsCreate),
  requestsVote: vi.fn(phase7Defaults.requestsVote),
  requestsSetStatus: vi.fn(phase7Defaults.requestsSetStatus),
  billingOverview: vi.fn(phase7Defaults.billingOverview),
  billingStart: vi.fn(phase7Defaults.billingStart),
  billingConfirm: vi.fn<
    (
      input: RouterInputs["billing"]["confirmCheckout"],
    ) => ReturnType<typeof phase7Defaults.billingConfirm>
  >(phase7Defaults.billingConfirm),
  billingCancel: vi.fn(phase7Defaults.billingCancel),
  realtimeReconcile: vi.fn(phase8Defaults.realtimeReconcile),
  searchQuery: vi.fn<(input: RouterInputs["search"]["query"]) => Promise<SearchOut>>(
    phase8Defaults.searchQuery,
  ),
  dashboardOverview: vi.fn<
    (
      input: RouterInputs["dashboard"]["overview"],
    ) => ReturnType<typeof phase7Defaults.dashboardOverview>
  >(phase7Defaults.dashboardOverview),
  deleteAccount: vi.fn<
    (input: { confirmation: string }) => ReturnType<typeof phase7Defaults.deleteAccount>
  >(phase7Defaults.deleteAccount),
  jiraTransition: vi.fn<
    (input: RouterInputs["jira"]["transition"]) => ReturnType<typeof appsDefaults.jiraTransition>
  >(appsDefaults.jiraTransition),
};

function options(key: string, queryFn: () => Promise<unknown>) {
  return () => ({ queryKey: [key], queryFn });
}

/** Like the real proxy: key = [path, { input, type }]; pathKey/pathFilter match every input. */
function procedure<I>(path: string, fn: (input: I) => Promise<unknown>) {
  const pathKey = () => [path.split(".")];
  return {
    pathKey,
    pathFilter: () => ({ queryKey: pathKey() }),
    queryKey: (input?: I) => [path.split("."), { input, type: "query" }],
    queryOptions: (input: I) => ({
      queryKey: [path.split("."), { input, type: "query" }],
      queryFn: () => fn(input),
    }),
    infiniteQueryOptions: (input: I, opts: { getNextPageParam: (last: never) => unknown }) => ({
      queryKey: [path.split("."), { input, type: "infinite" }],
      queryFn: ({ pageParam }: { pageParam?: string }) =>
        fn({ ...input, ...(pageParam ? { cursor: pageParam } : {}) } as I),
      initialPageParam: undefined,
      getNextPageParam: opts.getNextPageParam,
    }),
  };
}

/** Like the real proxy's router-level pathFilter (e.g. trpc.gmail.pathFilter()). */
function routerFilter(name: string) {
  return () => ({
    predicate: (query: { queryKey: readonly unknown[] }) => {
      const head = query.queryKey[0];
      return Array.isArray(head)
        ? head[0] === name
        : typeof head === "string" && (head === name || head.startsWith(`${name}.`));
    },
  });
}

export const fakeTrpc = {
  auth: {
    pathFilter: routerFilter("auth"),
    me: { queryOptions: options("auth.me", () => api.me()) },
    sessions: { queryOptions: options("auth.sessions", () => api.sessions()) },
  },
  health: { getHealth: { queryOptions: options("health", async () => ({ status: "healthy" })) } },
  dashboard: {
    pathFilter: routerFilter("dashboard"),
    summary: {
      queryOptions: options("dashboard.summary", () => api.summary()),
      pathFilter: () => ({ queryKey: ["dashboard.summary"] }),
    },
    overview: procedure("dashboard.overview", api.dashboardOverview),
  },
  gmail: {
    pathFilter: routerFilter("gmail"),
    list: procedure("gmail.list", (input: { view?: MailView }) => api.gmailList(input)),
    thread: procedure("gmail.thread", (input: { threadId: string }) => api.gmailThread(input)),
    labels: procedure("gmail.labels", () => api.gmailLabels()),
    drafts: procedure("gmail.drafts", () => api.drafts()),
  },
  calendar: {
    pathFilter: routerFilter("calendar"),
    range: procedure("calendar.range", (input: { from: string; to: string }) =>
      api.calendarRange(input),
    ),
    event: procedure("calendar.event", (input: { id: string }) => api.calendarEvent(input)),
    preferences: procedure("calendar.preferences", () => api.calendarPreferences()),
  },
  integrations: {
    pathFilter: routerFilter("integrations"),
    list: { queryOptions: options("integrations.list", () => api.integrations()) },
  },
  ai: {
    pathFilter: routerFilter("ai"),
    providers: procedure("ai.providers", () => api.aiProviders()),
    sessions: procedure("ai.sessions", () => api.aiSessions()),
    session: procedure("ai.session", (input: { id: string }) => api.aiSession(input)),
    recentActions: procedure("ai.recentActions", () => api.aiRecentActions()),
  },
  history: {
    pathFilter: routerFilter("history"),
    list: procedure("history.list", api.historyList),
    stats: procedure("history.stats", () => api.historyStats()),
  },
  settings: { get: procedure("settings.get", () => api.settingsGet()) },
  featureRequests: { list: procedure("featureRequests.list", () => api.requestsList()) },
  billing: {
    pathFilter: routerFilter("billing"),
    overview: procedure("billing.overview", () => api.billingOverview()),
  },
  search: { query: procedure("search.query", api.searchQuery) },
  realtime: {
    events: {
      subscriptionOptions: (
        _input: undefined,
        opts: SubscriptionCallbacks & { enabled?: boolean },
      ) => ({
        ...opts,
        enabled: opts.enabled ?? true,
        queryKey: [["realtime", "events"], { type: "any" }],
        subscribe: (callbacks: SubscriptionCallbacks) => {
          phase8.listeners.add(callbacks);
          queueMicrotask(() => callbacks.onStarted?.());
          return { unsubscribe: () => phase8.listeners.delete(callbacks) };
        },
      }),
    },
  },
  drive: { list: procedure("drive.list", api.driveList) },
  sheets: {
    list: procedure("sheets.list", () => api.sheetsList()),
    tabs: procedure("sheets.tabs", () => api.sheetsTabs()),
    read: procedure("sheets.read", () => api.sheetsRead()),
  },
  docs: {
    list: procedure("docs.list", () => api.docsList()),
    read: procedure("docs.read", () => api.docsRead()),
  },
  meet: { recent: procedure("meet.recent", () => api.meetRecent()) },
  slack: {
    channels: procedure("slack.channels", () => api.slackChannels()),
    history: procedure("slack.history", api.slackHistory),
  },
  github: { mine: procedure("github.mine", api.githubMine) },
  jira: {
    mine: procedure("jira.mine", () => api.jiraMine()),
    projects: procedure("jira.projects", () => api.jiraProjects()),
    transitions: procedure("jira.transitions", api.jiraTransitions),
  },
} as unknown as RouterContext["trpc"];

export const fakeClient = {
  auth: {
    revokeSession: { mutate: (input: { sessionId: string }) => api.revokeSession(input) },
  },
  integrations: {
    createConnectLink: {
      mutate: (input: { provider: string; returnTo?: string }) => api.createConnectLink(input),
    },
    finishConnect: { mutate: () => api.finishConnect() },
    disconnect: { mutate: (input: { provider: string }) => api.disconnect(input) },
  },
  gmail: {
    sync: { mutate: () => api.gmailSync() },
    archive: change("archive", (c) => withLabel(c, "INBOX", false)),
    unarchive: change("unarchive", (c) => withLabel(c, "INBOX", true)),
    trash: change("trash", (c) => withLabel(withLabel(c, "INBOX", false), "TRASH", true)),
    restore: change("restore", (c) => withLabel(withLabel(c, "TRASH", false), "INBOX", true)),
    markRead: change<{ read: boolean; auto: boolean }>("markRead", (c, i) => ({
      ...c,
      isUnread: !i.read,
    })),
    star: change<{ starred: boolean }>("star", (c, i) => ({ ...c, isStarred: i.starred })),
    setLabel: change<{ labelId: string; on: boolean }>("setLabel", (c, i) =>
      withLabel(c, i.labelId, i.on),
    ),
    composeContext: {
      mutate: (input: Parameters<typeof api.composeContext>[0]) => api.composeContext(input),
    },
    saveDraft: { mutate: (input: ComposeFields) => api.saveDraft(input) },
    openDraft: { mutate: (input: { draftId: string }) => api.openDraft(input) },
    discardDraft: {
      mutate: (input: { draftId: string; attachmentIds: string[] }) => api.discardDraft(input),
    },
    removeUploads: { mutate: (input: { ids: string[] }) => api.removeUploads(input) },
    send: { mutate: (input: ComposeFields) => api.send(input) },
    cancelSend: { mutate: (input: { actionId: string }) => api.cancelSend(input) },
    sendStatus: { query: (input: { actionId: string }) => api.sendStatus(input) },
    createLabel: { mutate: (input: { name: string }) => api.createLabel(input) },
    setPriority: {
      mutate: (input: { threadId: string; level: "urgent" | "important" | "normal" | "low" }) =>
        api.setPriority(input),
    },
  },
  calendar: {
    sync: { mutate: (input: { from: string; to: string }) => api.calendarSync(input) },
    setView: { mutate: (input: { view: "week" | "month" }) => api.setCalendarView(input) },
    createEvent: { mutate: (input: EventFieldsIn) => api.createEvent(input) },
    updateEvent: {
      mutate: (input: { id: string; fields: EventFieldsIn }) => api.updateEvent(input),
    },
    deleteEvent: {
      mutate: (input: { id: string; timeZone?: string }) => api.deleteEvent(input),
    },
  },
  ai: {
    checkKey: {
      mutate: (input: { provider: AiProviderId; key: string }) => api.aiCheckKey(input),
    },
    saveKey: { mutate: (input: { provider: AiProviderId; key: string }) => api.aiSaveKey(input) },
    removeKey: { mutate: (input: { provider: AiProviderId }) => api.aiRemoveKey(input) },
    setModel: {
      mutate: (input: { provider: AiProviderId; model: string }) => api.aiSetModel(input),
    },
    send: { mutate: (input: { sessionId?: string; text: string }) => api.aiSend(input) },
    /** Streams phase8.streamChunks, then the finished messages from api.aiSend (T8.6). */
    sendStream: {
      mutate: async (input: { sessionId?: string; text: string }) => {
        const pending = api.aiSend(input);
        pending.catch(() => undefined); // handled when the stream reaches it
        return (async function* () {
          yield { type: "reset" as const };
          for (const text of phase8.streamChunks) yield { type: "text" as const, text };
          yield { type: "done" as const, ...(await pending) };
        })();
      },
    },
    approveAction: { mutate: (input: { messageId: string }) => api.aiApprove(input) },
    denyAction: { mutate: (input: { messageId: string }) => api.aiDeny(input) },
    editAction: { mutate: (input: Parameters<typeof api.aiEdit>[0]) => api.aiEdit(input) },
    deleteSession: { mutate: (input: { id: string }) => api.aiDeleteSession(input) },
  },
  history: { undo: { mutate: (input: { id: string }) => api.historyUndo(input) } },
  settings: {
    update: { mutate: (input: RouterInputs["settings"]["update"]) => api.settingsUpdate(input) },
  },
  featureRequests: {
    create: {
      mutate: (input: RouterInputs["featureRequests"]["create"]) => api.requestsCreate(input),
    },
    vote: { mutate: (input: { id: string; on: boolean }) => api.requestsVote(input) },
    setStatus: {
      mutate: (input: RouterInputs["featureRequests"]["setStatus"]) => api.requestsSetStatus(input),
    },
  },
  realtime: { reconcile: { mutate: () => api.realtimeReconcile() } },
  billing: {
    startCheckout: { mutate: () => api.billingStart() },
    confirmCheckout: {
      mutate: (input: RouterInputs["billing"]["confirmCheckout"]) => api.billingConfirm(input),
    },
    cancel: { mutate: () => api.billingCancel() },
  },
  drive: { list: { query: (input: RouterInputs["drive"]["list"]) => api.driveList(input) } },
  sheets: {
    appendRow: { mutate: (input: RouterInputs["sheets"]["appendRow"]) => api.sheetsAppend(input) },
  },
  docs: { create: { mutate: (input: RouterInputs["docs"]["create"]) => api.docsCreate(input) } },
  meet: { create: { mutate: () => api.meetCreate() } },
  slack: { post: { mutate: (input: RouterInputs["slack"]["post"]) => api.slackPost(input) } },
  github: {
    createIssue: {
      mutate: (input: RouterInputs["github"]["createIssue"]) => api.githubCreate(input),
    },
  },
  jira: {
    create: { mutate: (input: RouterInputs["jira"]["create"]) => api.jiraCreate(input) },
    transition: {
      mutate: (input: RouterInputs["jira"]["transition"]) => api.jiraTransition(input),
    },
  },
  user: {
    dismissChecklist: { mutate: () => api.dismissChecklist() },
    touch: { mutate: () => api.touch() },
    syncTimeZone: { mutate: (input: { timeZone: string }) => api.syncTimeZone(input) },
    deleteAccount: { mutate: (input: { confirmation: string }) => api.deleteAccount(input) },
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
  useAuth: () => ({ getToken: async () => "test-token" }),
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
  api.integrations.mockReset();
  api.integrations.mockImplementation(async () => fakeIntegrations());
  api.createConnectLink.mockReset();
  api.createConnectLink.mockImplementation(async () => ({
    connectUrl: "https://hub.corsair.test/connect/abc",
  }));
  api.finishConnect.mockReset();
  api.finishConnect.mockImplementation(async () => ({
    returnTo: "http://localhost:3000/app/integrations",
    provider: null,
    status: null,
  }));
  api.disconnect.mockReset();
  api.disconnect.mockImplementation(async () => ({ ok: true as const }));
  api.dismissChecklist.mockClear();
  api.touch.mockClear();
  api.syncTimeZone.mockClear();
  for (const fn of [
    api.gmailList,
    api.gmailThread,
    api.gmailLabels,
    api.gmailSync,
    api.gmailAction,
  ]) {
    fn.mockClear();
  }
  for (const [name, impl] of Object.entries(composeDefaults)) {
    const fn = api[name as keyof typeof composeDefaults] as unknown as {
      mockReset: () => void;
      mockImplementation: (f: unknown) => void;
    };
    fn.mockReset();
    fn.mockImplementation(impl);
  }
  for (const [name, impl] of Object.entries(calendarDefaults)) {
    const fn = api[name as keyof typeof calendarDefaults] as unknown as {
      mockReset: () => void;
      mockImplementation: (f: unknown) => void;
    };
    fn.mockReset();
    fn.mockImplementation(impl);
  }
  for (const [name, impl] of Object.entries(aiDefaults)) {
    const fn = api[name as keyof typeof aiDefaults] as unknown as {
      mockReset: () => void;
      mockImplementation: (f: unknown) => void;
    };
    fn.mockReset();
    fn.mockImplementation(impl);
  }
  ai.state = fakeAiProviders();
  for (const [name, impl] of Object.entries(assistantDefaults)) {
    const fn = api[name as keyof typeof assistantDefaults] as unknown as {
      mockReset: () => void;
      mockImplementation: (f: unknown) => void;
    };
    fn.mockReset();
    fn.mockImplementation(impl);
  }
  for (const [name, impl] of Object.entries(phase7Defaults)) {
    const fn = api[name as keyof typeof phase7Defaults] as unknown as {
      mockReset: () => void;
      mockImplementation: (f: unknown) => void;
    };
    fn.mockReset();
    fn.mockImplementation(impl);
  }
  phase7.history = [];
  phase7.requests = [];
  phase7.billing = null;
  phase7.settings = {
    theme: "system",
    defaultCalendarView: "week",
    weekStartsOn: 1,
    timeZone: "Asia/Kolkata",
    timeZoneAuto: true,
    undoSendSeconds: 10,
    shortcutsEnabled: true,
  };
  for (const [name, impl] of Object.entries(appsDefaults)) {
    const fn = api[name as keyof typeof appsDefaults] as unknown as {
      mockReset: () => void;
      mockImplementation: (f: unknown) => void;
    };
    fn.mockReset();
    fn.mockImplementation(impl);
  }
  for (const [name, impl] of Object.entries(phase8Defaults)) {
    const fn = api[name as keyof typeof phase8Defaults] as unknown as {
      mockReset: () => void;
      mockImplementation: (f: unknown) => void;
    };
    fn.mockReset();
    fn.mockImplementation(impl);
  }
  phase8.listeners.clear();
  phase8.streamChunks = [];
  assistant.sessions.clear();
  setCalendar([]);
  setMailbox([]);
}
