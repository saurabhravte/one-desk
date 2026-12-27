/** `pnpm auth:check`: finds the setting that makes the API refuse sign-ins, without printing keys. */
import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createPublicKey } from "node:crypto";
import {
  envLineFor,
  issuerFromPublishableKey,
  localChecks,
  pemModulus,
  remoteChecks,
} from "./check-auth";

const HOST = "clever-cat-12.clerk.accounts.dev";
const PK = `pk_test_${Buffer.from(`${HOST}$`).toString("base64")}`;
const pem = () =>
  generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({
    type: "spki",
    format: "pem",
  }) as string;
const MY_PEM = pem();
const env = (extra: Record<string, string> = {}) => ({
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: PK,
  CLERK_SECRET_KEY: "sk_test_abc",
  CLERK_JWT_KEY: MY_PEM.replace(/\n/g, "\\n"),
  CLERK_ISSUER: `https://${HOST}`,
  WEB_URL: "http://localhost:3000",
  ...extra,
});

describe("auth:check", () => {
  it("reads the issuer from the publishable key", () => {
    expect(issuerFromPublishableKey(PK)).toBe(`https://${HOST}`);
    expect(issuerFromPublishableKey("pk_test_REPLACE_ME")).toBeNull();
    expect(issuerFromPublishableKey("nonsense")).toBeNull();
  });

  it("reads a PEM key written on one line with \\n, and refuses junk", () => {
    expect(pemModulus(MY_PEM.replace(/\n/g, "\\n"))).toMatch(/^[A-Za-z0-9_-]{100,}$/);
    expect(
      pemModulus("-----BEGIN PUBLIC KEY-----\\nREPLACE_ME\\n-----END PUBLIC KEY-----"),
    ).toBeNull();
  });

  it("passes matching settings and names the fix for a wrong issuer, audience and placeholders", () => {
    expect(localChecks(env()).checks.every((c) => c.ok)).toBe(true);
    const bad = localChecks(
      env({
        CLERK_ISSUER: "https://other.clerk.accounts.dev",
        CLERK_JWT_AUDIENCE: "x",
        CLERK_SECRET_KEY: "sk_test_REPLACE_ME",
      }),
    ).checks.filter((c) => !c.ok);
    expect(bad.map((c) => c.fix)).toEqual([
      "Fill in CLERK_SECRET_KEY in the root .env (SETUP §4).",
      `Set CLERK_ISSUER=https://${HOST}`,
      "Leave CLERK_JWT_AUDIENCE empty: Clerk's normal session tokens have no audience.",
    ]);
  });

  it("compares the key with Clerk's, checks the secret key and the clock, and never sends keys elsewhere", async () => {
    const n = pemModulus(MY_PEM)!;
    const fetchImpl = vi.fn(async (url: string | URL | Request) =>
      String(url).startsWith("https://api.clerk.com")
        ? Response.json({ keys: [{ n }] })
        : Response.json(
            { keys: [{ n }] },
            { headers: { date: new Date(Date.now() - 60_000).toUTCString() } },
          ),
    );
    const checks = await remoteChecks(
      env(),
      `https://${HOST}`,
      fetchImpl as unknown as typeof fetch,
    );
    expect(checks.map((c) => [c.ok, c.label.replace(/\d+ s\)/, "N s)")])).toEqual([
      [false, "This computer's clock is within 5 s of Clerk's (off by N s)"],
      [true, "CLERK_JWT_KEY is the signing key of that Clerk app"],
      [true, "CLERK_SECRET_KEY belongs to the same Clerk app"],
    ]);
    // The JWKS call carries nothing; only Clerk's own API gets the secret key.
    const [jwksUrl, jwksInit] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(jwksUrl).toBe(`https://${HOST}/.well-known/jwks.json`);
    expect(JSON.stringify(jwksInit)).not.toContain("sk_test");
  });

  it("spots a signing key from another Clerk app and a refused secret key", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) =>
      String(url).startsWith("https://api.clerk.com")
        ? new Response("{}", { status: 401 })
        : Response.json(
            { keys: [{ n: pemModulus(pem()) }] },
            { headers: { date: new Date().toUTCString() } },
          ),
    );
    const failed = (
      await remoteChecks(env(), `https://${HOST}`, fetchImpl as unknown as typeof fetch)
    ).filter((c) => !c.ok);
    expect(failed.map((c) => c.label)).toEqual([
      "CLERK_JWT_KEY is the signing key of that Clerk app",
      "CLERK_SECRET_KEY is accepted by Clerk",
    ]);
  });

  it("prints the exact CLERK_JWT_KEY line when it's still the placeholder, and doesn't blame the secret key", async () => {
    const jwk = createPublicKey(MY_PEM).export({ format: "jwk" }) as { n: string; e: string };
    const key = { kty: "RSA", n: jwk.n, e: jwk.e };
    const fetchImpl = vi.fn(async () =>
      Response.json({ keys: [key] }, { headers: { date: new Date().toUTCString() } }),
    );
    const checks = await remoteChecks(
      env({
        CLERK_JWT_KEY: '"-----BEGIN PUBLIC KEY-----\\nREPLACE_ME\\n-----END PUBLIC KEY-----"',
      }),
      `https://${HOST}`,
      fetchImpl as unknown as typeof fetch,
    );
    const offer = checks.find(
      (c) => c.label === "CLERK_JWT_KEY can be filled in from your Clerk app",
    );
    const line = envLineFor(key)!;
    expect(offer?.fix).toContain(line);
    // The line, as dotenv reads it, is the same key.
    const value = line.slice('CLERK_JWT_KEY="'.length, -1);
    expect(pemModulus(value)).toBe(jwk.n);
    expect(
      checks.find((c) => c.label === "CLERK_SECRET_KEY belongs to the same Clerk app")?.ok,
    ).toBe(true);
  });
});
