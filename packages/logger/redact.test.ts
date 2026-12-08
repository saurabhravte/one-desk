import { Writable } from "node:stream";
import winston from "winston";
import { describe, expect, it } from "vitest";
import { buildLogger, REDACTED, redact } from "./index";

const JWT =
  "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzEyMyIsInNpZCI6InNlc3NfMSJ9.c2lnbmF0dXJlLWJ5dGVz";
const SECRETS = [
  JWT,
  "sk_live_abcdefghijklmnop1234",
  "sk-proj-abcdefghijklmnopqrstuvwxyz",
  "sk-ant-api03-abcdefghijklmnopqrstu",
  "ck_prod_abcdefghijkl",
  "whsec_c2VjcmV0c2VjcmV0",
  "rzp_live_abcdefghijkl",
  "AIzaSyAbcdefghijklmnopqrstuvwx",
  "super-secret-password",
  "Dear Sam, the quarterly numbers are attached",
];

function captureLogger() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  const logger = buildLogger({
    level: "debug",
    json: true,
    transports: [new winston.transports.Stream({ stream })],
  });
  return { logger, output: () => lines.join("\n") };
}

describe("logger redaction", () => {
  it("never writes tokens, keys, passwords or email bodies", () => {
    const { logger, output } = captureLogger();
    logger.info(`request with Authorization: Bearer ${JWT}`, {
      headers: { authorization: `Bearer ${JWT}`, cookie: "session=abc", "x-request-id": "req-1" },
      user: { password: "super-secret-password", email: "sam@example.com" },
      ai: { apiKey: "sk-proj-abcdefghijklmnopqrstuvwxyz", provider: "openai" },
      keys: ["sk_live_abcdefghijklmnop1234", "ck_prod_abcdefghijkl"],
      webhook: { secret: "whsec_c2VjcmV0c2VjcmV0", svixSignature: "v1,abc" },
      email: { body_text: "Dear Sam, the quarterly numbers are attached", subject: "Q3" },
      note: "anthropic key sk-ant-api03-abcdefghijklmnopqrstu and google AIzaSyAbcdefghijklmnopqrstuvwx",
      billing: { rzpKey: "rzp_live_abcdefghijkl" },
    });
    const text = output();
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    expect(text).toContain(REDACTED);
    // Non-sensitive context survives.
    for (const kept of ["req-1", "sam@example.com", "openai", "Q3"]) expect(text).toContain(kept);
  });

  it("redacts secrets inside errors and their stacks", () => {
    const { logger, output } = captureLogger();
    const error = new Error(`upstream rejected token ${JWT}`);
    logger.error("Upstream failed", { err: error });
    const text = output();
    expect(text).not.toContain(JWT);
    expect(text).toContain("upstream rejected token");
  });

  it("hides the password in connection strings but keeps the host", () => {
    const out = redact({ url: "postgres://app_user:hunter2pass@db.internal:5432/dev" });
    expect(out.url).toBe(`postgres://app_user:${REDACTED}@db.internal:5432/dev`);
  });

  it("handles cycles and deep nesting without throwing", () => {
    const a: Record<string, unknown> = { name: "a" };
    a.self = a;
    let deep: Record<string, unknown> = { token: "t" };
    for (let i = 0; i < 20; i++) deep = { next: deep };
    expect(() => redact({ a, deep })).not.toThrow();
    expect(redact(a).self).toBe("[Circular]");
  });
});
