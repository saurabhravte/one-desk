import { describe, expect, it } from "vitest";
import {
  bodyText,
  decodeEntities,
  decodeWords,
  htmlToText,
  parseAddressList,
  parseMessage,
} from "./parse";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

describe("addresses", () => {
  it.each([
    ["bob@y.com", [{ name: "", email: "bob@y.com" }]],
    ["Asha Rao <Asha@Example.com>", [{ name: "Asha Rao", email: "asha@example.com" }]],
    [
      '"Doe, Jane" <jane@x.com>, bob@y.com',
      [
        { name: "Doe, Jane", email: "jane@x.com" },
        { name: "", email: "bob@y.com" },
      ],
    ],
    ["=?UTF-8?B?w4lsb2RpZQ==?= <elodie@x.fr>", [{ name: "Élodie", email: "elodie@x.fr" }]],
    ["undisclosed-recipients:;", []],
    ["", []],
  ])("%s", (input, expected) => {
    expect(parseAddressList(input)).toEqual(expected);
  });
});

describe("encoded words and entities", () => {
  it("decodes base64 and quoted-printable words", () => {
    expect(decodeWords("=?UTF-8?B?4pyFIERvbmU=?=")).toBe("✅ Done");
    expect(decodeWords("=?utf-8?Q?Caf=C3=A9_au_lait?=")).toBe("Café au lait");
    expect(decodeWords("=?UTF-8?Q?a?= =?UTF-8?Q?b?=")).toBe("ab");
    expect(decodeWords("Plain subject")).toBe("Plain subject");
  });

  it("decodes HTML entities in snippets", () => {
    expect(decodeEntities("It&#39;s &quot;fine&quot; &amp; done &#x2713;")).toBe(
      'It\'s "fine" & done ✓',
    );
    expect(decodeEntities("&bogus; stays")).toBe("&bogus; stays");
  });
});

describe("bodies are plain text only", () => {
  it("drops scripts, styles and tags, keeps paragraphs and lists", () => {
    const html = `<html><head><style>p{color:red}</style><title>x</title></head><body>
      <script>alert(1)</script><p>Hi Priya,</p><p>Agenda:<br>• one</p><ul><li>Budget</li><li>Hiring</li></ul>
      <img src="https://tracker.example/p.gif"><a href="https://x">Link</a> &amp; more</body></html>`;
    const text = htmlToText(html);
    expect(text).not.toMatch(/alert|color:red|<|tracker/);
    expect(text).toContain("Hi Priya,");
    expect(text).toContain("• Budget");
    expect(text).toContain("Link & more");
  });

  it("prefers text/plain and ignores attachment parts", () => {
    const payload = {
      mimeType: "multipart/mixed",
      parts: [
        {
          mimeType: "multipart/alternative",
          parts: [
            { mimeType: "text/plain", body: { data: b64("Plain body\r\n\r\n\r\n\r\nend") } },
            { mimeType: "text/html", body: { data: b64("<p>HTML body</p>") } },
          ],
        },
        { mimeType: "text/plain", filename: "notes.txt", body: { attachmentId: "a1", size: 10 } },
      ],
    };
    expect(bodyText(payload)).toBe("Plain body\n\nend");
  });

  it("falls back to HTML when there's no plain part", () => {
    expect(
      bodyText({ mimeType: "text/html", body: { data: b64("<div>Only <b>HTML</b></div>") } }),
    ).toBe("Only HTML");
  });
});

describe("parseMessage", () => {
  const message = {
    id: "m1",
    threadId: "t1",
    labelIds: ["INBOX", "UNREAD", "STARRED", "Label_1"],
    snippet: "Can we move it to Friday&#39;s slot?",
    internalDate: String(Date.UTC(2026, 11, 10, 9, 30)),
    payload: {
      mimeType: "multipart/mixed",
      headers: [
        { name: "From", value: "Asha Rao <asha@example.com>" },
        { name: "to", value: "priya@example.com, Sam <sam@example.com>" },
        { name: "Cc", value: "ops@example.com" },
        { name: "Subject", value: "=?UTF-8?Q?Q1_plan_=E2=80=94_review?=" },
      ],
      parts: [
        { mimeType: "text/plain", body: { data: b64("Hello") } },
        {
          partId: "1",
          mimeType: "application/pdf",
          filename: "plan.pdf",
          body: { attachmentId: "x", size: 2048 },
        },
      ],
    },
  };

  it("projects headers, flags and attachments", () => {
    expect(parseMessage(message, true)).toEqual({
      externalId: "m1",
      threadId: "t1",
      fromName: "Asha Rao",
      fromEmail: "asha@example.com",
      toRecipients: [
        { name: "", email: "priya@example.com" },
        { name: "Sam", email: "sam@example.com" },
      ],
      cc: [{ name: "", email: "ops@example.com" }],
      subject: "Q1 plan — review",
      snippet: "Can we move it to Friday's slot?",
      bodyText: "Hello",
      labelIds: ["INBOX", "UNREAD", "STARRED", "Label_1"],
      isUnread: true,
      isStarred: true,
      isArchived: false,
      isTrashed: false,
      hasAttachments: true,
      attachments: [{ partId: "1", filename: "plan.pdf", mimeType: "application/pdf", size: 2048 }],
      receivedAt: new Date(Date.UTC(2026, 11, 10, 9, 30)),
    });
  });

  it("leaves the body unknown for metadata fetches", () => {
    expect(parseMessage(message, false)?.bodyText).toBeNull();
  });

  it("marks archived and trashed mail", () => {
    expect(parseMessage({ ...message, labelIds: ["Label_1"] }, false)).toMatchObject({
      isArchived: true,
      isTrashed: false,
      isUnread: false,
    });
    expect(parseMessage({ ...message, labelIds: ["TRASH"] }, false)?.isTrashed).toBe(true);
  });

  it("skips drafts and messages without an id", () => {
    expect(parseMessage({ ...message, labelIds: ["DRAFT"] }, false)).toBeNull();
    expect(parseMessage({ ...message, id: undefined } as never, false)).toBeNull();
  });

  it("uses the Date header when Gmail gives no internal date", () => {
    const noInternal = { ...message, internalDate: undefined } as never;
    const withDate = {
      ...message,
      internalDate: undefined,
      payload: {
        ...message.payload,
        headers: [{ name: "Date", value: "Tue, 08 Dec 2026 10:00:00 +0000" }],
      },
    } as never;
    expect(parseMessage(withDate, false)?.receivedAt.toISOString()).toBe(
      "2026-12-08T10:00:00.000Z",
    );
    expect(parseMessage(noInternal, false)?.receivedAt.getTime()).toBe(0);
  });
});
