/**
 * In-memory stand-ins for Corsair, for tests only (never imported by app code).
 * `createFakeMailbox()` behaves like Gmail for the calls GmailGateway makes: list with
 * a small subset of search (`after:`, `in:inbox`, label ids), get as metadata/full,
 * threads, label changes, trash, labels, drafts (reading back the real MIME our
 * builder writes), sending a draft and attachment downloads.
 */
import { randomBytes } from "node:crypto";
import { vi } from "vitest";
import {
  assertAppEndpoint,
  isAgentContext,
  type ApprovalGateway,
  type AppsGateway,
  type HeldAction,
} from "./clients/corsair";
import type {
  CalendarApiEvent,
  CalendarGateway,
  GmailApiLabel,
  GmailApiMessage,
  GmailDraftRef,
  GmailGateway,
} from "./clients/corsair";
import { decodeWords } from "./gmail/parse";

export type FakeMessage = {
  id: string;
  threadId?: string;
  from?: string;
  to?: string;
  cc?: string;
  subject?: string;
  snippet?: string;
  /** Plain-text body; `html` adds an HTML alternative. */
  text?: string;
  html?: string;
  attachments?: { filename: string; mimeType: string; size: number; data?: Buffer }[];
  labelIds?: string[];
  /** Extra headers (Message-ID, References, Reply-To, Bcc, In-Reply-To …). */
  headers?: Record<string, string>;
  receivedAt: Date;
};

/** Gmail-style error with an HTTP status. */
function gmailError(status: number, message: string): Error {
  return Object.assign(new Error(message), { status });
}

/** Reads back what utils/mime.ts writes (enough for tests, not a general parser). */
export function parseRawMessage(raw: string): {
  headers: Record<string, string>;
  text: string;
  attachments: { filename: string; mimeType: string; size: number; data: Buffer }[];
} {
  const mime = Buffer.from(raw, "base64url").toString("utf8");
  const split = (block: string) => {
    const at = block.indexOf("\r\n\r\n");
    const head = (at === -1 ? block : block.slice(0, at)).replace(/\r\n[ \t]/g, " ");
    const headers: Record<string, string> = {};
    for (const line of head.split("\r\n")) {
      const colon = line.indexOf(":");
      if (colon > 0) headers[line.slice(0, colon).toLowerCase()] = line.slice(colon + 1).trim();
    }
    return { headers, body: at === -1 ? "" : block.slice(at + 4) };
  };
  const decode = (body: string) => Buffer.from(body.replace(/\s+/g, ""), "base64");
  const top = split(mime);
  const boundary = /boundary="([^"]+)"/.exec(top.headers["content-type"] ?? "")?.[1];
  if (!boundary) {
    return { headers: top.headers, text: decode(top.body).toString("utf8"), attachments: [] };
  }
  const parts = top.body
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((p) => split(p.replace(/^\r\n/, "")));
  const [textPart, ...files] = parts;
  return {
    headers: top.headers,
    text: textPart ? decode(textPart.body).toString("utf8") : "",
    attachments: files.map((f) => {
      const data = decode(f.body);
      const disposition = f.headers["content-disposition"] ?? "";
      const star = /filename\*=UTF-8''([^;\s]+)/.exec(disposition)?.[1];
      const plain = /filename="([^"]*)"/.exec(disposition)?.[1] ?? "";
      return {
        filename: star ? decodeURIComponent(star) : plain,
        mimeType: (f.headers["content-type"] ?? "").split(";")[0]!.trim(),
        size: data.length,
        data,
      };
    }),
  };
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

function toApi(m: FakeMessage, format: "metadata" | "full", only?: string[]): GmailApiMessage {
  const pairs: [string, string | undefined][] = [
    ["From", m.from],
    ["To", m.to],
    ["Cc", m.cc],
    ["Subject", m.subject],
    ["Date", m.receivedAt.toUTCString()],
    ["Message-ID", `<${m.id}@mail.test>`],
    ...Object.entries(m.headers ?? {}),
  ];
  const wanted = only?.map((h) => h.toLowerCase());
  const headers = pairs.flatMap(([name, value]) =>
    value === undefined || (format === "metadata" && wanted && !wanted.includes(name.toLowerCase()))
      ? []
      : [{ name, value }],
  );
  const textPart = { partId: "0.0", mimeType: "text/plain", body: { data: b64(m.text ?? "") } };
  const alternative = m.html
    ? {
        partId: "0",
        mimeType: "multipart/alternative",
        parts: [textPart, { partId: "0.1", mimeType: "text/html", body: { data: b64(m.html) } }],
      }
    : textPart;
  const attachments = (m.attachments ?? []).map((a, i) => ({
    partId: String(i + 1),
    mimeType: a.mimeType,
    filename: a.filename,
    body: { attachmentId: `att_${m.id}_${i}`, size: a.size },
  }));
  return {
    id: m.id,
    threadId: m.threadId ?? m.id,
    labelIds: m.labelIds ?? ["INBOX"],
    snippet: m.snippet ?? (m.text ?? "").slice(0, 100),
    internalDate: String(m.receivedAt.getTime()),
    payload:
      format === "metadata"
        ? {
            mimeType: attachments.length ? "multipart/mixed" : "text/plain",
            headers,
            ...(attachments.length ? { parts: attachments } : {}),
          }
        : {
            mimeType: "multipart/mixed",
            headers,
            parts: [alternative, ...attachments],
          },
  };
}

/**
 * `owner`: when set, only that tenant sees these messages (like Corsair scoping every
 * call to one person's Google account); everyone else gets an empty mailbox.
 */
export function createFakeMailbox(options: { owner?: string; approvals?: FakeApprovals } = {}) {
  const all = new Map<string, FakeMessage>();
  const empty = new Map<string, FakeMessage>();
  const box = (tenant: string) => (options.owner && tenant !== options.owner ? empty : all);
  const messages = all;
  const labels: GmailApiLabel[] = [
    { id: "INBOX", name: "INBOX", type: "system" },
    { id: "STARRED", name: "STARRED", type: "system" },
    { id: "UNREAD", name: "UNREAD", type: "system" },
    { id: "Label_1", name: "Clients", type: "user" },
  ];
  const drafts = new Map<string, { box: Map<string, FakeMessage>; messageId: string }>();
  let seq = 0;
  const now = { value: new Date() };

  /** Stores a draft's raw MIME as a DRAFT message in the tenant's mailbox. */
  function storeDraft(tenant: string, draftId: string, raw: string, threadId?: string) {
    const parsed = parseRawMessage(raw);
    const messageId = `msg_d${++seq}`;
    const h = parsed.headers;
    const message: FakeMessage = {
      id: messageId,
      threadId: threadId ?? messageId,
      from: h.from ? decodeWords(h.from) : "me@gmail.test",
      ...(h.to ? { to: decodeWords(h.to) } : {}),
      ...(h.cc ? { cc: decodeWords(h.cc) } : {}),
      subject: decodeWords(h.subject ?? ""),
      text: parsed.text,
      attachments: parsed.attachments,
      labelIds: ["DRAFT"],
      headers: Object.fromEntries(
        (
          [
            ["Bcc", h.bcc],
            ["In-Reply-To", h["in-reply-to"]],
            ["References", h.references],
          ] as const
        ).flatMap(([k, v]) => (v ? [[k, decodeWords(v)]] : [])),
      ),
      receivedAt: now.value,
    };
    const target = box(tenant);
    target.set(messageId, message);
    drafts.set(draftId, { box: target, messageId });
    return {
      draftId,
      messageId,
      threadId: threadId ?? null,
    } satisfies GmailDraftRef;
  }

  function findDraft(tenant: string, draftId: string) {
    const draft = drafts.get(draftId);
    if (!draft || draft.box !== box(tenant))
      throw gmailError(404, "Requested entity was not found.");
    return draft;
  }

  const sorted = (tenant: string) =>
    [...box(tenant).values()].sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime());

  const gateway = {
    listMessageIds: vi.fn<GmailGateway["listMessageIds"]>(async (tenant, options) => {
      let list = sorted(tenant).filter((m) => !(m.labelIds ?? ["INBOX"]).includes("TRASH"));
      const after = options.q?.match(/after:(\d+)/)?.[1];
      if (after) list = list.filter((m) => m.receivedAt.getTime() / 1000 > Number(after));
      if (options.q?.includes("-in:drafts"))
        list = list.filter((m) => !(m.labelIds ?? []).includes("DRAFT"));
      if (options.q?.includes(" in:inbox") || options.q?.startsWith("in:inbox"))
        list = list.filter((m) => (m.labelIds ?? ["INBOX"]).includes("INBOX"));
      if (options.labelIds?.length) {
        list = list.filter((m) =>
          options.labelIds!.every((l) => (m.labelIds ?? ["INBOX"]).includes(l)),
        );
      }
      const start = options.pageToken ? Number(options.pageToken) : 0;
      const size = options.maxResults ?? 100;
      const page = list.slice(start, start + size);
      return {
        ids: page.map((m) => ({ id: m.id, threadId: m.threadId ?? m.id })),
        nextPageToken: start + size < list.length ? String(start + size) : null,
      };
    }),
    getMessage: vi.fn<GmailGateway["getMessage"]>(async (tenant, id, format, headers) => {
      const m = box(tenant).get(id);
      if (!m) throw gmailError(404, `Gmail: message ${id} not found`);
      return toApi(m, format, headers);
    }),
    getThread: vi.fn<GmailGateway["getThread"]>(async (tenant, threadId) =>
      sorted(tenant)
        .filter((m) => (m.threadId ?? m.id) === threadId)
        .reverse()
        .map((m) => toApi(m, "full")),
    ),
    modifyMessages: vi.fn<GmailGateway["modifyMessages"]>(async (tenant, ids, add, remove) => {
      for (const id of ids) {
        const m = box(tenant).get(id);
        if (!m) continue;
        const set = new Set(m.labelIds ?? ["INBOX"]);
        add.forEach((l) => set.add(l));
        remove.forEach((l) => set.delete(l));
        m.labelIds = [...set];
      }
    }),
    trashMessage: vi.fn<GmailGateway["trashMessage"]>(async (tenant, id) => {
      const m = box(tenant).get(id);
      if (m) m.labelIds = [...(m.labelIds ?? ["INBOX"]).filter((l) => l !== "INBOX"), "TRASH"];
    }),
    untrashMessage: vi.fn<GmailGateway["untrashMessage"]>(async (tenant, id) => {
      const m = box(tenant).get(id);
      if (m) m.labelIds = [...(m.labelIds ?? []).filter((l) => l !== "TRASH"), "INBOX"];
    }),
    trashThread: vi.fn<GmailGateway["trashThread"]>(async (tenant, threadId) => {
      for (const m of box(tenant).values()) {
        if ((m.threadId ?? m.id) === threadId) await gateway.trashMessage(tenant, m.id);
      }
    }),
    untrashThread: vi.fn<GmailGateway["untrashThread"]>(async (tenant, threadId) => {
      for (const m of box(tenant).values()) {
        if ((m.threadId ?? m.id) === threadId) await gateway.untrashMessage(tenant, m.id);
      }
    }),
    listLabels: vi.fn<GmailGateway["listLabels"]>(async () => labels),
    createLabel: vi.fn<GmailGateway["createLabel"]>(async (_tenant, name) => {
      if (labels.some((l) => l.name?.toLowerCase() === name.toLowerCase())) {
        throw gmailError(409, "Label name exists or conflicts");
      }
      const label: GmailApiLabel = { id: `Label_${labels.length + 1}`, name, type: "user" };
      labels.push(label);
      return label;
    }),
    listDrafts: vi.fn<GmailGateway["listDrafts"]>(async (tenant, { maxResults }) => {
      const mine = [...drafts.entries()]
        .filter(([, d]) => d.box === box(tenant))
        .map(([draftId, d]) => ({ draftId, messageId: d.messageId }))
        .reverse();
      return { drafts: mine.slice(0, maxResults), nextPageToken: null };
    }),
    getDraft: vi.fn<GmailGateway["getDraft"]>(async (tenant, draftId, format) => {
      const draft = findDraft(tenant, draftId);
      return { draftId, message: toApi(draft.box.get(draft.messageId)!, format) };
    }),
    createDraft: vi.fn<GmailGateway["createDraft"]>(async (tenant, raw, threadId) =>
      storeDraft(tenant, `draft_${++seq}`, raw, threadId),
    ),
    updateDraft: vi.fn<GmailGateway["updateDraft"]>(async (tenant, draftId, raw, threadId) => {
      const draft = findDraft(tenant, draftId);
      draft.box.delete(draft.messageId);
      return storeDraft(tenant, draftId, raw, threadId);
    }),
    deleteDraft: vi.fn<GmailGateway["deleteDraft"]>(async (tenant, draftId) => {
      const draft = findDraft(tenant, draftId);
      draft.box.delete(draft.messageId);
      drafts.delete(draftId);
    }),
    sendDraft: vi.fn<GmailGateway["sendDraft"]>(async (tenant, draftId) => {
      const draft = findDraft(tenant, draftId);
      const message = draft.box.get(draft.messageId)!;
      message.labelIds = ["SENT"];
      message.receivedAt = now.value;
      delete message.headers?.Bcc;
      drafts.delete(draftId);
      return { id: message.id, threadId: message.threadId ?? message.id };
    }),
    getAttachment: vi.fn<GmailGateway["getAttachment"]>(async (tenant, messageId, partId) => {
      const m = box(tenant).get(messageId);
      const file = m?.attachments?.[Number(partId) - 1];
      if (!file) throw gmailError(404, "Attachment not found");
      return {
        data: file.data ?? Buffer.alloc(file.size, 7),
        mimeType: file.mimeType,
        filename: file.filename,
      };
    }),
  } satisfies GmailGateway;
  guardAgentWrites(gateway, "gmail", options.approvals, {
    write: {
      createDraft: "drafts.create",
      updateDraft: "drafts.update",
      sendDraft: "drafts.send",
      modifyMessages: "messages.batchModify",
      untrashMessage: "messages.untrash",
      untrashThread: "threads.untrash",
      createLabel: "labels.create",
    },
    destructive: ["deleteDraft", "trashMessage", "trashThread"],
  });

  return {
    gateway,
    add(...list: FakeMessage[]) {
      for (const m of list) messages.set(m.id, { labelIds: ["INBOX"], ...m });
    },
    get: (id: string) => messages.get(id),
    remove: (id: string) => messages.delete(id),
    /** Drafts currently in the (owner's) mailbox, newest last. */
    drafts: () =>
      [...drafts.entries()]
        .filter(([, d]) => d.box === all)
        .map(([draftId, d]) => ({ draftId, message: all.get(d.messageId)! })),
    labels,
    /** Time stamped on drafts and sent messages. */
    setNow(date: Date) {
      now.value = date;
    },
  };
}

/**
 * An in-memory Google Calendar (primary calendar) for tests. Events are stored as the
 * API returns them; `listEvents` filters by overlap with [timeMin, timeMax) the way
 * Google does (all-day events by their dates, read as UTC), sorts by start and pages.
 * `owner`: as for the mailbox, other tenants see an empty calendar.
 */
export function createFakeCalendar(
  options: { owner?: string; pageSize?: number; approvals?: FakeApprovals } = {},
) {
  const events = new Map<string, CalendarApiEvent>();
  /** Emails Google would have sent: one entry per write with sendUpdates "all". */
  const notified: { eventId: string; kind: "update" | "cancel"; to: string[] }[] = [];
  let seq = 0;
  const startOf = (e: CalendarApiEvent) =>
    Date.parse(e.start?.dateTime ?? `${e.start?.date ?? "1970-01-01"}T00:00:00Z`);
  const endOf = (e: CalendarApiEvent) =>
    Date.parse(e.end?.dateTime ?? `${e.end?.date ?? "1970-01-01"}T00:00:00Z`);
  const owns = (tenant: string) => !options.owner || tenant === options.owner;
  const missing = () => gmailError(404, "Not Found");
  const guests = (e: CalendarApiEvent) =>
    (e.attendees ?? []).filter((a) => !a.self && a.email).map((a) => a.email!);
  const nextEtag = (e: CalendarApiEvent | undefined) =>
    `"${Number(String(e?.etag ?? '"0"').replaceAll('"', "")) + 1}"`;

  const gateway = {
    listEvents: vi.fn<CalendarGateway["listEvents"]>(async (tenant, o) => {
      if (!owns(tenant)) return { items: [], nextPageToken: null };
      const from = Date.parse(o.timeMin);
      const to = Date.parse(o.timeMax);
      const matching = [...events.values()]
        .filter((e) => e.status !== "cancelled" && endOf(e) > from && startOf(e) < to)
        .sort((a, b) => startOf(a) - startOf(b));
      const size = Math.min(o.maxResults ?? 250, options.pageSize ?? 250);
      const offset = o.pageToken ? Number(o.pageToken) : 0;
      const items = matching.slice(offset, offset + size);
      const next = offset + size < matching.length ? String(offset + size) : null;
      return { items: structuredClone(items), nextPageToken: next };
    }),
    getEvent: vi.fn<CalendarGateway["getEvent"]>(async (tenant, id) => {
      const e = owns(tenant) ? events.get(id) : undefined;
      if (!e || e.status === "cancelled") throw missing();
      return structuredClone(e);
    }),
    // Like Corsair 0.2.69: no query parameters, so no emails and no Meet link.
    createEvent: vi.fn<CalendarGateway["createEvent"]>(async (tenant, body) => {
      if (!owns(tenant)) throw gmailError(403, "Forbidden");
      seq += 1;
      const id = `new${seq}`;
      const { conferenceData: _ignored, ...rest } = body;
      const event: CalendarApiEvent = {
        ...rest,
        id,
        status: "confirmed",
        etag: '"1"',
        htmlLink: `https://www.google.com/calendar/event?eid=${id}`,
        organizer: { email: "me@gmail.test", self: true },
      };
      events.set(id, event);
      return structuredClone(event);
    }),
    updateEvent: vi.fn<CalendarGateway["updateEvent"]>(async (tenant, id, body, o) => {
      const before = owns(tenant) ? events.get(id) : undefined;
      if (!before || before.status === "cancelled") throw missing();
      const event: CalendarApiEvent = { ...structuredClone(body), id, etag: nextEtag(before) };
      if (o.conferenceDataVersion === 1) {
        if (body.conferenceData?.createRequest) {
          const uri = `https://meet.google.com/${id}-meet`;
          event.hangoutLink = uri;
          event.conferenceData = { entryPoints: [{ entryPointType: "video", uri }] };
        } else {
          delete event.hangoutLink;
          delete event.conferenceData;
        }
      } else {
        // Version 0: Google keeps the conference whatever the body says.
        delete event.hangoutLink;
        delete event.conferenceData;
        if (before.hangoutLink) event.hangoutLink = before.hangoutLink;
        if (before.conferenceData) event.conferenceData = before.conferenceData;
      }
      events.set(id, event);
      const to = [...new Set([...guests(before), ...guests(event)])];
      if (o.sendUpdates === "all" && to.length) notified.push({ eventId: id, kind: "update", to });
      return structuredClone(event);
    }),
    deleteEvent: vi.fn<CalendarGateway["deleteEvent"]>(async (tenant, id, o) => {
      const before = owns(tenant) ? events.get(id) : undefined;
      if (!before || before.status === "cancelled") throw gmailError(410, "Deleted");
      events.delete(id);
      if (o.sendUpdates === "all" && guests(before).length) {
        notified.push({ eventId: id, kind: "cancel", to: guests(before) });
      }
    }),
  } satisfies CalendarGateway;
  guardAgentWrites(gateway, "googlecalendar", options.approvals, {
    write: { createEvent: "events.create", updateEvent: "events.update" },
    destructive: ["deleteEvent"],
  });

  return {
    gateway,
    notified,
    add(...list: CalendarApiEvent[]) {
      for (const e of list) events.set(e.id!, { status: "confirmed", ...e });
    },
    get: (id: string) => events.get(id),
    remove: (id: string) => events.delete(id),
    all: () => [...events.values()],
  };
}

/** A timed event from `start` for `minutes` (ISO instants), for tests. */
export function timedEvent(
  id: string,
  start: string,
  minutes: number,
  extra: Partial<CalendarApiEvent> = {},
): CalendarApiEvent {
  const end = new Date(Date.parse(start) + minutes * 60_000).toISOString();
  return {
    id,
    summary: `Event ${id}`,
    start: { dateTime: start, timeZone: "UTC" },
    end: { dateTime: end, timeZone: "UTC" },
    htmlLink: `https://www.google.com/calendar/event?eid=${id}`,
    organizer: { email: "me@gmail.test", self: true },
    etag: '"1"',
    ...extra,
  };
}

// ── the assistant's writes (strict mode) ────────────────────────────────────────

type FakeHeld = HeldAction & { tenant: string; run: () => Promise<unknown> };

/**
 * Corsair's approvals for tests (D94): a write made inside `runAsAgent` is held instead
 * of run, with an error shaped like Corsair's PermissionRequiredError (our review link
 * carries the token); approving and executing runs the original call.
 */
export function createFakeApprovals() {
  const held = new Map<string, FakeHeld>();
  const mine = (tenant: string, token: string) => {
    const h = held.get(token);
    return h && h.tenant === tenant ? h : undefined;
  };
  const gateway: ApprovalGateway = {
    find: vi.fn<ApprovalGateway["find"]>(async (tenant, token) => {
      const h = mine(tenant, token);
      return h
        ? { plugin: h.plugin, endpoint: h.endpoint, status: h.status, expiresAt: h.expiresAt }
        : null;
    }),
    decide: vi.fn<ApprovalGateway["decide"]>(async (tenant, token, decision) => {
      const h = mine(tenant, token);
      if (!h || h.status !== "pending") return false;
      if (h.expiresAt.getTime() <= Date.now()) {
        h.status = "expired";
        return false;
      }
      h.status = decision;
      return true;
    }),
    execute: vi.fn<ApprovalGateway["execute"]>(async (tenant, token) => {
      const h = mine(tenant, token);
      if (!h || h.status !== "approved") throw new Error("held action isn't approved");
      h.status = "executing";
      try {
        const result = await h.run();
        h.status = "completed";
        return result;
      } catch (error) {
        h.status = "failed";
        throw error;
      }
    }),
  };
  return {
    gateway,
    held,
    /** Holds a call like Corsair does: stores it and throws PermissionRequiredError. */
    hold(tenant: string, plugin: string, endpoint: string, run: () => Promise<unknown>): never {
      const token = randomBytes(32).toString("hex");
      held.set(token, {
        tenant,
        plugin,
        endpoint,
        status: "pending",
        expiresAt: new Date(Date.now() + 15 * 60_000),
        run,
      });
      const error = new Error(`onedesk-approval:http://localhost:3000/app/ai/approve/${token}`);
      error.name = "PermissionRequiredError";
      throw error;
    },
    /** Pending tokens, oldest first. */
    pending: () => [...held.entries()].filter(([, h]) => h.status === "pending").map(([t]) => t),
    expire(token: string) {
      const h = held.get(token);
      if (h) h.expiresAt = new Date(Date.now() - 1000);
    },
  };
}
export type FakeApprovals = ReturnType<typeof createFakeApprovals>;

/** Inside `runAsAgent`: writes are held (or refused without approvals), destructive calls denied. */
function guardAgentWrites(
  gateway: object,
  plugin: string,
  approvals: FakeApprovals | undefined,
  methods: { write: Record<string, string>; destructive: string[] },
) {
  const target = gateway as Record<
    string,
    (tenant: string, ...rest: unknown[]) => Promise<unknown>
  >;
  const denied = (endpoint: string) => {
    const error = new Error(`Action '${endpoint}' is not allowed.`);
    error.name = "PermissionDeniedError";
    return error;
  };
  for (const [name, endpoint] of Object.entries(methods.write)) {
    const original = target[name]!;
    target[name] = vi.fn(async (tenant: string, ...rest: unknown[]) => {
      if (!isAgentContext()) return original(tenant, ...rest);
      if (!approvals) throw denied(endpoint);
      return approvals.hold(tenant, plugin, endpoint, () => original(tenant, ...rest));
    });
  }
  for (const name of methods.destructive) {
    const original = target[name]!;
    target[name] = vi.fn(async (tenant: string, ...rest: unknown[]) => {
      if (isAgentContext()) throw denied(name);
      return original(tenant, ...rest);
    });
  }
}

// ── the Phase 6 apps ────────────────────────────────────────────────────────────

/** Endpoints that write (held for the assistant, like Corsair's strict mode). */
const APP_WRITES = new Set([
  "googlesheets.values.append",
  "googledocs.documents.createDocumentMarkdown",
  "googlemeet.spaces.create",
  "slack.messages.post",
  "github.issues.create",
  "jira.issues.create",
  "jira.issues.transition",
]);

/**
 * A fake AppsGateway: answers from `handlers["plugin.endpoint"]`, records every call
 * (tenant, plugin, endpoint, args), refuses endpoints off the allowlist like the real one,
 * and holds writes made inside `runAsAgent` through the given approvals.
 */
export function createFakeApps(
  handlers: Record<string, (args: Record<string, unknown>, tenant: string) => unknown> = {},
  approvals?: FakeApprovals,
) {
  const calls: {
    tenant: string;
    plugin: string;
    endpoint: string;
    args: Record<string, unknown>;
  }[] = [];
  const gateway: AppsGateway = {
    call: vi.fn(async (tenant, plugin, endpoint, args) => {
      assertAppEndpoint(plugin, endpoint);
      const key = `${plugin}.${endpoint}`;
      const run = async () => {
        calls.push({ tenant, plugin, endpoint, args: args as Record<string, unknown> });
        const handler = handlers[key];
        if (!handler) throw new Error(`no fake for ${key}`);
        return handler(args as Record<string, unknown>, tenant);
      };
      if (isAgentContext() && APP_WRITES.has(key)) {
        if (!approvals) {
          const error = new Error(`Action '${endpoint}' is not allowed.`);
          error.name = "PermissionDeniedError";
          throw error;
        }
        return approvals.hold(tenant, plugin, endpoint, run);
      }
      return run();
    }),
  };
  return { gateway, calls, handlers };
}
