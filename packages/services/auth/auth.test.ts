/**
 * Session JWT verification (SECURITY §2, T1.22). Every bad token is UNAUTHORIZED
 * with the same generic error; only a properly signed, current token from our
 * issuer and our web origin passes. No network: Clerk verifies against the PEM key.
 */
import { describe, expect, it } from "vitest";
import HistoryService from "../history";
import { signTestSessionToken } from "../testing";
import { UnauthorizedError } from "../utils/errors";
import AuthService from "./index";

const auth = new AuthService(new HistoryService());

async function rejects(token: string | null | undefined): Promise<void> {
  const error = await auth.verify(token).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(UnauthorizedError);
  expect((error as UnauthorizedError).code).toBe("UNAUTHORIZED");
}

describe("AuthService.verify", () => {
  it("accepts a valid token and returns the Clerk ids and expiry", async () => {
    const token = signTestSessionToken({ sub: "user_valid", sid: "sess_valid", expiresIn: 120 });
    const session = await auth.verify(token);
    expect(session.clerkId).toBe("user_valid");
    expect(session.sessionId).toBe("sess_valid");
    expect(session.expiresAt).toBeGreaterThan(Date.now());
    expect(session.expiresAt).toBeLessThanOrEqual(Date.now() + 121_000);
  });

  it("rejects a token without azp (we always pin authorized parties)", async () => {
    await rejects(signTestSessionToken({ azp: null }));
  });

  it.each([
    ["missing", undefined],
    ["null", null],
    ["empty", ""],
    ["not a JWT", "hello"],
    ["two segments", "aaa.bbb"],
    ["bad characters", "a$b.c$d.e$f"],
    ["oversized", `${"a".repeat(5000)}.${"b".repeat(5000)}.c`],
  ])("rejects a %s token", async (_label, token) => {
    await rejects(token);
  });

  it("rejects an expired token", async () => {
    await rejects(signTestSessionToken({ expiresIn: -60 }));
  });

  it("rejects a token that is not valid yet", async () => {
    await rejects(signTestSessionToken({ notBefore: 300 }));
  });

  it("rejects a token for another web origin (azp)", async () => {
    await rejects(signTestSessionToken({ azp: "https://evil.example" }));
  });

  it("rejects a token from another issuer", async () => {
    await rejects(signTestSessionToken({ iss: "https://clerk.someone-else.test" }));
  });

  it("rejects a token signed with another key", async () => {
    await rejects(signTestSessionToken({ forged: true }));
  });

  it("rejects an unsigned alg:none token", async () => {
    await rejects(signTestSessionToken({ algNone: true }));
  });

  it("rejects a token whose payload was edited after signing", async () => {
    const [header, , signature] = signTestSessionToken({ sub: "user_a" }).split(".");
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(
      JSON.stringify({
        sub: "user_admin",
        sid: "sess_x",
        iss: "https://clerk.onedesk.test",
        exp: now + 60,
        nbf: now - 5,
      }),
    ).toString("base64url");
    await rejects(`${header}.${payload}.${signature}`);
  });

  it("rejects a Clerk token that is not a session token (e.g. a JWT template)", async () => {
    await rejects(signTestSessionToken({ category: "cl_B7d4PD222AAA" }));
  });

  it("rejects a token without a session id", async () => {
    await rejects(signTestSessionToken({ claims: { sid: undefined } }));
  });

  it("rejects a token without a subject", async () => {
    await rejects(signTestSessionToken({ claims: { sub: "" } }));
  });

  it("never puts the token in the error message", async () => {
    const token = signTestSessionToken({ forged: true });
    const error = (await auth.verify(token).catch((e: unknown) => e)) as Error;
    expect(error.message).not.toContain(token);
    expect(error).toBeInstanceOf(UnauthorizedError);
    expect((error as UnauthorizedError).userMessage).not.toContain(token);
  });
});
