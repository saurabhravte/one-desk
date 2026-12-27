import { describe, expect, it } from "vitest";
import { decodeWords } from "../gmail/parse";
import {
  buildMime,
  encodeWord,
  formatAddress,
  MimeError,
  prefixSubject,
  toRaw,
  type MimeMessage,
} from "./mime";

const base: MimeMessage = {
  from: { name: "Priya Shah", email: "priya@acme.in" },
  to: [{ name: "Asha Rao", email: "asha@acme.in" }],
  subject: "Q1 budget",
  text: "Hi Asha,\nLooks good.\n\nPriya",
  boundary: "BOUNDARY",
};

/** Splits a message into header lines (unfolded) and body. */
function parse(mime: string) {
  const [head, ...rest] = mime.split("\r\n\r\n");
  const headers = head!.replace(/\r\n /g, " ").split("\r\n");
  const get = (name: string) =>
    headers
      .find((h) => h.toLowerCase().startsWith(`${name.toLowerCase()}: `))
      ?.slice(name.length + 2);
  return { headers, get, body: rest.join("\r\n\r\n") };
}

const decodeBase64Body = (body: string) =>
  Buffer.from(body.replace(/\r\n/g, ""), "base64").toString("utf8");

describe("buildMime", () => {
  it("writes a plain-text message with the right headers and CRLF line ends", () => {
    const mime = buildMime(base);
    const { get, body } = parse(mime);
    expect(get("From")).toBe("Priya Shah <priya@acme.in>");
    expect(get("To")).toBe("Asha Rao <asha@acme.in>");
    expect(get("Subject")).toBe("Q1 budget");
    expect(get("MIME-Version")).toBe("1.0");
    expect(get("Content-Type")).toBe('text/plain; charset="UTF-8"');
    expect(decodeBase64Body(body)).toBe("Hi Asha,\r\nLooks good.\r\n\r\nPriya");
    expect(mime).not.toMatch(/[^\r]\n/);
    for (const line of mime.split("\r\n")) expect(line.length).toBeLessThanOrEqual(998);
  });

  it("leaves From out when the address isn't known (Gmail fills it in)", () => {
    const { from: _from, ...noFrom } = base;
    expect(parse(buildMime(noFrom)).get("From")).toBeUndefined();
  });

  it("keeps Cc and Bcc, and leaves out empty lists", () => {
    const { get } = parse(
      buildMime({
        ...base,
        cc: [{ email: "karan@acme.in" }, { name: "Meera", email: "meera@client.co" }],
        bcc: [{ email: "boss@acme.in" }],
      }),
    );
    expect(get("Cc")).toBe("karan@acme.in, Meera <meera@client.co>");
    expect(get("Bcc")).toBe("boss@acme.in");
    expect(parse(buildMime(base)).get("Cc")).toBeUndefined();
  });

  it("encodes non-English subjects and names so they arrive intact", () => {
    const subject = "बजट — Q1 review: नमस्ते and a long tail to force several encoded words";
    const { get } = parse(
      buildMime({ ...base, subject, to: [{ name: "Zoë Müller", email: "zoe@example.de" }] }),
    );
    expect(decodeWords(get("Subject")!)).toBe(subject);
    expect(decodeWords(get("To")!)).toBe("Zoë Müller <zoe@example.de>");
    for (const word of get("Subject")!.split(" ")) expect(word.length).toBeLessThanOrEqual(75);
  });

  it("quotes names with commas or quotes", () => {
    expect(formatAddress({ name: 'Rao, Asha "AR"', email: "asha@acme.in" })).toBe(
      '"Rao, Asha \\"AR\\"" <asha@acme.in>',
    );
  });

  it("refuses line breaks anywhere in headers, so nothing can add a hidden header", () => {
    const attempts: Partial<MimeMessage>[] = [
      { subject: "Hi\r\nBcc: spy@evil.com" },
      { subject: "Hi\nBcc: spy@evil.com" },
      { to: [{ name: "Asha\r\nBcc: spy@evil.com", email: "asha@acme.in" }] },
      { to: [{ email: "asha@acme.in\r\nBcc: spy@evil.com" }] },
      {
        attachments: [
          {
            filename: "a.txt\r\nBcc: spy@evil.com",
            mimeType: "text/plain",
            data: Buffer.from("x"),
          },
        ],
      },
    ];
    for (const attempt of attempts) {
      expect(() => buildMime({ ...base, ...attempt })).toThrow(MimeError);
    }
  });

  it("refuses things that aren't addresses, and a message with nobody to send to", () => {
    expect(() => buildMime({ ...base, to: [{ email: "not an address" }] })).toThrow(MimeError);
    expect(() => buildMime({ ...base, to: [] })).toThrow("Add at least one person");
    expect(
      parse(buildMime({ ...base, to: [], requireRecipients: false })).get("To"),
    ).toBeUndefined();
  });

  it("threads a reply with In-Reply-To and References, and ignores malformed ids", () => {
    const { get } = parse(
      buildMime({
        ...base,
        inReplyTo: "<b@mail.gmail.com>",
        references: ["<a@mail.gmail.com>", "junk", "<b@mail.gmail.com>"],
      }),
    );
    expect(get("In-Reply-To")).toBe("<b@mail.gmail.com>");
    expect(get("References")).toBe("<a@mail.gmail.com> <b@mail.gmail.com>");
    expect(() => buildMime({ ...base, inReplyTo: "b@mail" })).toThrow(MimeError);
  });

  it("attaches files byte-for-byte in a multipart/mixed message", () => {
    const pdf = Buffer.from(Array.from({ length: 3000 }, (_, i) => i % 256));
    const mime = buildMime({
      ...base,
      attachments: [
        { filename: "budget.pdf", mimeType: "application/pdf", data: pdf },
        { filename: "बजट नोट.txt", mimeType: "text/plain", data: Buffer.from("नमस्ते") },
        { filename: "x", mimeType: "not a type", data: Buffer.from("x") },
      ],
    });
    const { get, body } = parse(mime);
    expect(get("Content-Type")).toBe('multipart/mixed; boundary="BOUNDARY"');
    const parts = body
      .split("--BOUNDARY")
      .slice(1, -1)
      .map((p) => p.replace(/^\r\n/, ""));
    expect(parts).toHaveLength(4);
    expect(body.trimEnd().endsWith("--BOUNDARY--")).toBe(true);

    const [text, file, unicode, odd] = parts.map(parse);
    expect(decodeBase64Body(text!.body)).toContain("Looks good.");
    expect(file!.get("Content-Type")).toBe('application/pdf; name="budget.pdf"');
    expect(file!.get("Content-Disposition")).toBe('attachment; filename="budget.pdf"');
    expect(Buffer.from(file!.body.replace(/\r\n/g, ""), "base64").equals(pdf)).toBe(true);
    expect(unicode!.get("Content-Disposition")).toContain(
      `filename*=UTF-8''${encodeURIComponent("बजट नोट.txt")}`,
    );
    expect(decodeBase64Body(unicode!.body)).toBe("नमस्ते");
    expect(odd!.get("Content-Type")).toBe('application/octet-stream; name="x"');
  });

  it("uses a fresh random boundary when none is given", () => {
    const { boundary: _boundary, ...withFile } = base;
    const a = buildMime({ ...withFile, attachments: [] });
    expect(a).not.toContain("boundary");
    const file = [{ filename: "a.txt", mimeType: "text/plain", data: Buffer.from("a") }];
    const one = parse(buildMime({ ...withFile, attachments: file })).get("Content-Type");
    const two = parse(buildMime({ ...withFile, attachments: file })).get("Content-Type");
    expect(one).toMatch(/boundary="onedesk_[0-9a-f]{24}"/);
    expect(one).not.toBe(two);
  });
});

describe("helpers", () => {
  it("toRaw is base64url without padding and decodes back", () => {
    const mime = buildMime({ ...base, text: "?>?>~~ ÿ" });
    const raw = toRaw(mime);
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(Buffer.from(raw, "base64url").toString("utf8")).toBe(mime);
  });

  it("leaves plain ASCII alone in encodeWord", () => {
    expect(encodeWord("Plain subject")).toBe("Plain subject");
  });

  it("prefixes Re and Fwd once", () => {
    expect(prefixSubject("Re", "Lunch")).toBe("Re: Lunch");
    expect(prefixSubject("Re", "RE: Lunch")).toBe("RE: Lunch");
    expect(prefixSubject("Fwd", "Lunch")).toBe("Fwd: Lunch");
    expect(prefixSubject("Fwd", "Fw: Lunch")).toBe("Fw: Lunch");
    expect(prefixSubject("Re", "")).toBe("Re:");
  });
});
