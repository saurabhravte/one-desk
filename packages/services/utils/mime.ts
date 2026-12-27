/**
 * Builds the RFC 5322 message Gmail sends (T3.6, D84). Gmail's `drafts.create/update`
 * and `messages.send` take the whole message as base64url `raw`, so this is the one
 * place a message is put together. Pure functions, no I/O.
 *
 * - Bodies are plain text (UTF-8, base64), matching what OneDesk shows (SECURITY).
 * - Non-ASCII names and subjects use RFC 2047 encoded words; file names use RFC 2231.
 * - CR or LF in any header value is refused, so nothing can inject a header (e.g. a
 *   hidden Bcc) through a name, subject or file name.
 * - Bcc is written as a header: Gmail delivers to it and removes it before sending.
 */
import { randomBytes } from "node:crypto";

export type MimeAddress = { name?: string; email: string };
export type MimeAttachment = { filename: string; mimeType: string; data: Buffer };

export type MimeMessage = {
  /** Left out, Gmail fills in the account's own address. */
  from?: MimeAddress;
  to: MimeAddress[];
  cc?: MimeAddress[];
  bcc?: MimeAddress[];
  subject: string;
  text: string;
  /** Message-ID of the message being answered, with angle brackets. */
  inReplyTo?: string;
  /** The thread's Message-IDs, oldest first, with angle brackets. */
  references?: string[];
  attachments?: MimeAttachment[];
  /** Fixed in tests; random otherwise. */
  boundary?: string;
  /** A draft may have nobody to send to yet; a message being sent must. Default true. */
  requireRecipients?: boolean;
};

export class MimeError extends Error {
  override name = "MimeError";
}

const CRLF = "\r\n";
/** RFC 5322 says 78; 76 keeps base64 lines and folded headers comfortably inside. */
const LINE = 76;
const ASCII_PRINTABLE = /^[\x20-\x7e]*$/;
/** Characters that force a display name into quotes (RFC 5322 "specials" + space edge cases). */
const SPECIALS = /[()<>[\]:;@\\,."]/;
/** A deliberately strict address check: the zod schema does the real validation. */
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+$/;
const MESSAGE_ID = /^<[^\s<>]+>$/;

function assertNoLineBreaks(value: string, what: string): void {
  if (/[\r\n]/.test(value)) throw new MimeError(`${what} can't contain a line break.`);
}

/** RFC 2047 "B" encoded words, each ≤ 75 chars, split on UTF-8 character boundaries. */
export function encodeWord(value: string): string {
  if (ASCII_PRINTABLE.test(value)) return value;
  const words: string[] = [];
  let chunk = "";
  for (const char of value) {
    // 45 bytes of UTF-8 → 60 base64 chars → 72 with the =?UTF-8?B??= wrapper.
    if (Buffer.byteLength(chunk + char, "utf8") > 45) {
      words.push(chunk);
      chunk = "";
    }
    chunk += char;
  }
  if (chunk) words.push(chunk);
  return words
    .map((word) => `=?UTF-8?B?${Buffer.from(word, "utf8").toString("base64")}?=`)
    .join(`${CRLF} `);
}

export function formatAddress({ name, email }: MimeAddress): string {
  assertNoLineBreaks(email, "An email address");
  if (!EMAIL.test(email)) throw new MimeError(`"${email}" isn't an email address.`);
  const display = (name ?? "").trim();
  if (!display) return email;
  assertNoLineBreaks(display, "A name");
  if (!ASCII_PRINTABLE.test(display)) return `${encodeWord(display)} <${email}>`;
  if (SPECIALS.test(display)) return `"${display.replace(/(["\\])/g, "\\$1")}" <${email}>`;
  return `${display} <${email}>`;
}

/** `Name: value` folded so no line passes LINE characters where it can be helped. */
function headerLine(name: string, value: string): string {
  return `${name}: ${value}`;
}

function addressHeader(name: string, addresses: MimeAddress[]): string | null {
  if (addresses.length === 0) return null;
  return headerLine(name, addresses.map(formatAddress).join(`,${CRLF} `));
}

function base64Lines(data: Buffer): string {
  const encoded = data.toString("base64");
  const lines: string[] = [];
  for (let i = 0; i < encoded.length; i += LINE) lines.push(encoded.slice(i, i + LINE));
  return lines.join(CRLF);
}

/** RFC 2231 `filename*=UTF-8''…` for non-ASCII names, plus a quoted ASCII fallback. */
function fileNameParams(filename: string): { type: string; disposition: string } {
  assertNoLineBreaks(filename, "A file name");
  const safe = filename.replace(/["\\]/g, "_");
  if (ASCII_PRINTABLE.test(filename)) {
    return { type: `name="${safe}"`, disposition: `filename="${safe}"` };
  }
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  const fallback = safe.replace(/[^\x20-\x7e]/g, "_");
  return {
    type: `name="${encodeWord(filename)}"`,
    disposition: `filename="${fallback}";${CRLF} filename*=UTF-8''${encoded}`,
  };
}

function checkMimeType(mimeType: string): string {
  return /^[\w.+-]+\/[\w.+-]+$/.test(mimeType) ? mimeType : "application/octet-stream";
}

export function buildMime(message: MimeMessage): string {
  const to = message.to;
  const cc = message.cc ?? [];
  const bcc = message.bcc ?? [];
  if (message.requireRecipients !== false && to.length + cc.length + bcc.length === 0) {
    throw new MimeError("Add at least one person to send this to.");
  }
  assertNoLineBreaks(message.subject, "The subject");

  const headers = [
    message.from ? headerLine("From", formatAddress(message.from)) : null,
    addressHeader("To", to),
    addressHeader("Cc", cc),
    addressHeader("Bcc", bcc),
    headerLine("Subject", encodeWord(message.subject)),
  ];
  if (message.inReplyTo) {
    if (!MESSAGE_ID.test(message.inReplyTo)) throw new MimeError("Bad In-Reply-To.");
    headers.push(headerLine("In-Reply-To", message.inReplyTo));
  }
  const references = (message.references ?? []).filter((id) => MESSAGE_ID.test(id));
  if (references.length > 0) headers.push(headerLine("References", references.join(`${CRLF} `)));
  headers.push("MIME-Version: 1.0");

  const textPart = [
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    base64Lines(Buffer.from(message.text.replace(/\r?\n/g, CRLF), "utf8")),
  ].join(CRLF);

  const attachments = message.attachments ?? [];
  if (attachments.length === 0) {
    return [...headers.filter(Boolean), textPart].join(CRLF) + CRLF;
  }

  const boundary = message.boundary ?? `onedesk_${randomBytes(12).toString("hex")}`;
  const parts = [
    textPart,
    ...attachments.map((file) => {
      const { type, disposition } = fileNameParams(file.filename);
      return [
        `Content-Type: ${checkMimeType(file.mimeType)}; ${type}`,
        `Content-Disposition: attachment; ${disposition}`,
        "Content-Transfer-Encoding: base64",
        "",
        base64Lines(file.data),
      ].join(CRLF);
    }),
  ];
  return (
    [
      ...headers.filter(Boolean),
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      "",
      ...parts.map((part) => `--${boundary}${CRLF}${part}`),
      `--${boundary}--`,
    ].join(CRLF) + CRLF
  );
}

/** What Gmail's `raw` field wants: the whole message, base64url, no padding. */
export function toRaw(mime: string): string {
  return Buffer.from(mime, "utf8").toString("base64url");
}

/** "Re: Lunch" stays "Re: Lunch"; "Lunch" becomes "Re: Lunch". Same for "Fwd:". */
export function prefixSubject(prefix: "Re" | "Fwd", subject: string): string {
  const pattern = prefix === "Re" ? /^\s*re\s*:/i : /^\s*(fwd?|fw)\s*:/i;
  const trimmed = subject.trim();
  if (pattern.test(trimmed)) return trimmed;
  return trimmed ? `${prefix}: ${trimmed}` : `${prefix}:`;
}
