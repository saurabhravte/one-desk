/**
 * Gmail API message → our projection (T3.1). Pure functions, no I/O.
 *
 * Bodies are kept as plain text only: HTML is reduced to text here and never stored
 * or rendered, so a message can't run script or load trackers in OneDesk (SECURITY).
 */
import type { GmailApiMessage, GmailApiPart } from "../clients/corsair";

export type Address = { name: string; email: string };
export type Attachment = { partId: string; filename: string; mimeType: string; size: number };

export type ParsedMessage = {
  externalId: string;
  threadId: string;
  fromName: string;
  fromEmail: string;
  toRecipients: Address[];
  cc: Address[];
  subject: string;
  snippet: string;
  /** null when the message was fetched without its body (format "metadata"). */
  bodyText: string | null;
  labelIds: string[];
  isUnread: boolean;
  isStarred: boolean;
  isArchived: boolean;
  isTrashed: boolean;
  hasAttachments: boolean;
  attachments: Attachment[];
  receivedAt: Date;
};

const MAX_BODY_CHARS = 200_000;
const MAX_SUBJECT_CHARS = 2_000;

export function header(part: GmailApiPart | undefined, name: string): string | undefined {
  const lower = name.toLowerCase();
  return part?.headers?.find((h) => h.name?.toLowerCase() === lower)?.value;
}

/** RFC 2047 encoded words (`=?UTF-8?B?…?=`, `=?utf-8?Q?…?=`) → text. */
export function decodeWords(value: string): string {
  return value
    .replace(/\?=\s+=\?/g, "?==?") // whitespace between encoded words is dropped
    .replace(
      /=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g,
      (_m, charset: string, encoding: string, text: string) => {
        try {
          const bytes =
            encoding.toUpperCase() === "B"
              ? Buffer.from(text, "base64")
              : Buffer.from(
                  text
                    .replace(/_/g, " ")
                    .replace(/=([0-9A-Fa-f]{2})/g, (_x, hex: string) =>
                      String.fromCharCode(parseInt(hex, 16)),
                    ),
                  "latin1",
                );
          return new TextDecoder(charset.toLowerCase() === "utf8" ? "utf-8" : charset).decode(
            bytes,
          );
        } catch {
          return text;
        }
      },
    );
}

/** `"Doe, Jane" <jane@x.com>, bob@y.com` → addresses. Tolerates commas inside quotes. */
export function parseAddressList(value: string | undefined): Address[] {
  if (!value) return [];
  const out: Address[] = [];
  let current = "";
  let quoted = false;
  let angle = 0;
  for (const ch of value) {
    if (ch === '"') quoted = !quoted;
    else if (ch === "<" && !quoted) angle++;
    else if (ch === ">" && !quoted) angle = Math.max(0, angle - 1);
    if (ch === "," && !quoted && angle === 0) {
      push(current);
      current = "";
    } else current += ch;
  }
  push(current);
  return out;

  function push(raw: string) {
    const text = raw.trim();
    if (!text) return;
    const match = text.match(/^(.*?)<([^<>]+)>\s*$/);
    const email = (match ? match[2]! : text).trim().replace(/^mailto:/i, "");
    if (!email.includes("@")) return;
    const name = match
      ? decodeWords(
          match[1]!
            .trim()
            .replace(/^"(.*)"$/, "$1")
            .replace(/\\"/g, '"'),
        )
      : "";
    out.push({ name: name.trim(), email: email.toLowerCase() });
  }
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  copy: "©",
  reg: "®",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n =
        code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** HTML → readable plain text. Drops head/style/script entirely; keeps paragraph breaks. */
export function htmlToText(html: string): string {
  const text = html
    .replace(/<(head|style|script|title|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h[1-6]|blockquote|section|article|header|footer)>/gi, "\n\n")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<\/(td|th)>/gi, "\t")
    .replace(/<[^>]+>/g, "");
  return tidy(decodeEntities(text));
}

function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t ]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodeData(data: string | undefined): string {
  if (!data) return "";
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function* walk(part: GmailApiPart | undefined): Generator<GmailApiPart> {
  if (!part) return;
  yield part;
  for (const child of part.parts ?? []) yield* walk(child);
}

const isAttachment = (p: GmailApiPart) => Boolean(p.filename && p.filename.trim());

/** The body as plain text: text/plain when there is one, else the HTML reduced to text. */
export function bodyText(payload: GmailApiPart | undefined): string | null {
  const parts = [...walk(payload)].filter((p) => !isAttachment(p));
  const plain = parts.find((p) => p.mimeType === "text/plain" && p.body?.data);
  if (plain) return tidy(decodeData(plain.body!.data)).slice(0, MAX_BODY_CHARS);
  const html = parts.find((p) => p.mimeType === "text/html" && p.body?.data);
  if (html) return htmlToText(decodeData(html.body!.data)).slice(0, MAX_BODY_CHARS);
  return null;
}

export function attachmentsOf(payload: GmailApiPart | undefined): Attachment[] {
  return [...walk(payload)].filter(isAttachment).map((p, i) => ({
    partId: p.partId ?? String(i),
    filename: p.filename!.trim().slice(0, 255),
    mimeType: p.mimeType ?? "application/octet-stream",
    size: p.body?.size ?? 0,
  }));
}

/**
 * Projects one API message. `withBody` is true when it was fetched as "full".
 * Returns null for messages that aren't mail to show (drafts, or no id).
 */
export function parseMessage(message: GmailApiMessage, withBody: boolean): ParsedMessage | null {
  if (!message.id) return null;
  const labels = message.labelIds ?? [];
  if (labels.includes("DRAFT")) return null;
  const payload = message.payload;
  const from = parseAddressList(header(payload, "From"))[0];
  const internal = Number(message.internalDate);
  const dateHeader = header(payload, "Date");
  const receivedAt =
    Number.isFinite(internal) && internal > 0
      ? new Date(internal)
      : dateHeader && !Number.isNaN(Date.parse(dateHeader))
        ? new Date(dateHeader)
        : new Date(0);
  const attachments = attachmentsOf(payload);
  return {
    externalId: message.id,
    threadId: message.threadId ?? message.id,
    fromName: from?.name ?? "",
    fromEmail: from?.email ?? "",
    toRecipients: parseAddressList(header(payload, "To")),
    cc: parseAddressList(header(payload, "Cc")),
    subject: decodeWords(header(payload, "Subject") ?? "")
      .trim()
      .slice(0, MAX_SUBJECT_CHARS),
    snippet: decodeEntities(message.snippet ?? ""),
    bodyText: withBody ? (bodyText(payload) ?? "") : null,
    labelIds: labels,
    isUnread: labels.includes("UNREAD"),
    isStarred: labels.includes("STARRED"),
    isArchived: !labels.includes("INBOX"),
    isTrashed: labels.includes("TRASH"),
    hasAttachments: attachments.length > 0,
    attachments,
    receivedAt,
  };
}
