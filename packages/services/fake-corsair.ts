/**
 * In-memory stand-ins for Corsair, for tests only (never imported by app code).
 * `createFakeMailbox()` behaves like Gmail for the calls GmailGateway makes: list with
 * a small subset of search (`after:`, `in:inbox`, label ids), get as metadata/full,
 * threads, label changes, trash.
 */
import { vi } from "vitest";
import type { GmailApiLabel, GmailApiMessage, GmailGateway } from "./clients/corsair";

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
  attachments?: { filename: string; mimeType: string; size: number }[];
  labelIds?: string[];
  receivedAt: Date;
};

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

function toApi(m: FakeMessage, format: "metadata" | "full"): GmailApiMessage {
  const pairs: [string, string | undefined][] = [
    ["From", m.from],
    ["To", m.to],
    ["Cc", m.cc],
    ["Subject", m.subject],
    ["Date", m.receivedAt.toUTCString()],
  ];
  const headers = pairs.flatMap(([name, value]) => (value === undefined ? [] : [{ name, value }]));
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
export function createFakeMailbox(options: { owner?: string } = {}) {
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
    getMessage: vi.fn<GmailGateway["getMessage"]>(async (tenant, id, format) => {
      const m = box(tenant).get(id);
      if (!m) throw new Error(`Gmail: message ${id} not found`);
      return toApi(m, format);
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
  } satisfies GmailGateway;

  return {
    gateway,
    add(...list: FakeMessage[]) {
      for (const m of list) messages.set(m.id, { labelIds: ["INBOX"], ...m });
    },
    get: (id: string) => messages.get(id),
    remove: (id: string) => messages.delete(id),
  };
}
