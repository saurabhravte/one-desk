/**
 * Session JWT verification (SECURITY §2, T1.22). Every bad token is UNAUTHORIZED
 * with the same generic error; only a properly signed, current token from our
 * issuer and our web origin passes. No network: Clerk verifies against the PEM key.
 */
import { logger } from "@repo/logger";
import { describe, expect, it, vi } from "vitest";
import { authorizedOrigins, unverifiedAzp } from "../clients/clerk";
import HistoryService from "../history";
import { signTestSessionToken, TEST_WEB_URL } from "../testing";
import { UnauthorizedError } from "../utils/errors";
import AuthService, { rejectionHint } from "./index";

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

describe("explaining a rejected sign-in (login loop help)", () => {
  it("accepts localhost and 127.0.0.1 for the same port in development only", () => {
    expect(authorizedOrigins("http://localhost:3000", "development")).toEqual([
      "http://localhost:3000",
      "http://127.0.0.1:3000",
    ]);
    expect(authorizedOrigins("http://127.0.0.1:3000/", "test")).toEqual([
      "http://127.0.0.1:3000",
      "http://localhost:3000",
    ]);
    // Another port is still another app; production stays exact.
    expect(authorizedOrigins("http://localhost:3000", "development")).not.toContain(
      "http://localhost:3001",
    );
    expect(authorizedOrigins("https://app.onedesk.test", "production")).toEqual([
      "https://app.onedesk.test",
    ]);
  });

  it("says what to check, and logs the address a token was made for, never the token", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => logger);
    const token = signTestSessionToken({ azp: "http://localhost:3001" });
    await rejects(token);
    expect(warn).toHaveBeenCalledWith("Session token rejected", {
      reason: "token-invalid-authorized-parties",
      hint: rejectionHint("token-invalid-authorized-parties"),
      tokenMadeFor: "http://localhost:3001",
      accepted: authorizedOrigins(TEST_WEB_URL, "test"),
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(token);
    expect(rejectionHint("token-invalid-authorized-parties")).toMatch(/WEB_URL/);
    expect(rejectionHint("token-not-active-yet")).toMatch(/clock/);
    expect(rejectionHint("token-invalid-signature")).toMatch(/CLERK_JWT_KEY/);

    // Routine rejections stay quiet.
    warn.mockClear();
    await rejects(signTestSessionToken({ expiresIn: -60 }));
    await rejects(null);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("reads a token's azp for the log without trusting it", () => {
    expect(unverifiedAzp(signTestSessionToken({ azp: "http://localhost:3001/path" }))).toBe(
      "http://localhost:3001",
    );
    expect(unverifiedAzp("not.a.token")).toBeNull();
    expect(unverifiedAzp(signTestSessionToken({ azp: null }))).toBeNull();
  });
});
