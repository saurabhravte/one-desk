/**
 * Test helpers for anything that runs AuthService or WebhooksService (services, trpc,
 * api). Never imported by production code.
 *
 * `installTestAuthEnv()` must run before `env.ts` is first imported (call it from a
 * Vitest `setupFiles` entry). It puts throwaway secrets in process.env:
 *   - an RSA key pair standing in for Clerk's JWT signing key,
 *   - a random AES key for ENCRYPTION_KEY,
 *   - a random Svix secret for CLERK_WEBHOOK_SIGNING_SECRET.
 * No vendor network call is ever made with these.
 */
import { createSign, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { Webhook } from "svix";
import { CLERK_SESSION_TOKEN_CATEGORY } from "./clients/clerk-token";
import { TEST_CLERK_ISSUER, TEST_WEB_URL } from "./test-env.mjs";

export { TEST_CLERK_ISSUER, TEST_WEB_URL, testServicesEnv } from "./test-env.mjs";

export function installTestAuthEnv(): void {
  // Always fresh throwaway values: tests must never pick up real keys from a .env.
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.CLERK_JWT_KEY = publicKey.export({ type: "spki", format: "pem" }).toString();
  process.env.TEST_CLERK_PRIVATE_KEY = privateKey
    .export({ type: "pkcs8", format: "pem" })
    .toString();
  process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64");
  process.env.ENCRYPTION_KEY_VERSION = "1";
  delete process.env.ENCRYPTION_KEYS_PREVIOUS;
  process.env.CLERK_WEBHOOK_SIGNING_SECRET = `whsec_${randomBytes(24).toString("base64")}`;
}

const b64url = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");

export type TestTokenOptions = {
  /** Clerk user id; default a random `user_…` */
  sub?: string;
  /** Clerk session id; default a random `sess_…` */
  sid?: string;
  iss?: string;
  /** Authorised party (the web origin); `null` leaves it out */
  azp?: string | null;
  /** Seconds from now; negative = already expired. Default 60. */
  expiresIn?: number;
  /** Seconds from now for `nbf`; default -5 */
  notBefore?: number;
  /** Sign with a key that is NOT the configured one */
  forged?: boolean;
  /** Produce an unsigned `alg: none` token */
  algNone?: boolean;
  /** Override the JOSE `cat` header (e.g. a JWT-template token) */
  category?: string;
  /** Extra or overriding claims */
  claims?: Record<string, unknown>;
};

/** Builds a Clerk-shaped session JWT signed with the test key (or deliberately broken). */
export function signTestSessionToken(options: TestTokenOptions = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: Record<string, unknown> = {
    sub: options.sub ?? `user_${randomUUID().replaceAll("-", "")}`,
    sid: options.sid ?? `sess_${randomUUID().replaceAll("-", "")}`,
    iss: options.iss ?? TEST_CLERK_ISSUER,
    iat: now - 5,
    nbf: now + (options.notBefore ?? -5),
    exp: now + (options.expiresIn ?? 60),
    ...(options.azp === null ? {} : { azp: options.azp ?? TEST_WEB_URL }),
    ...options.claims,
  };

  if (options.algNone) return `${b64url({ alg: "none", typ: "JWT" })}.${b64url(payload)}.`;

  const signingInput = `${b64url({ alg: "RS256", typ: "JWT", kid: "test", cat: options.category ?? CLERK_SESSION_TOKEN_CATEGORY })}.${b64url(payload)}`;
  const key = options.forged
    ? generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey
    : process.env.TEST_CLERK_PRIVATE_KEY;
  if (!key) throw new Error("installTestAuthEnv() has not run");
  const signature = createSign("RSA-SHA256").update(signingInput).sign(key).toString("base64url");
  return `${signingInput}.${signature}`;
}

export type SignedTestWebhook = {
  body: string;
  headers: { "svix-id": string; "svix-timestamp": string; "svix-signature": string };
};

/** Signs a webhook body exactly as Svix (Clerk's sender) does. */
export function signTestWebhook(
  event: unknown,
  options: { id?: string; at?: Date; secret?: string } = {},
): SignedTestWebhook {
  const secret = options.secret ?? process.env.CLERK_WEBHOOK_SIGNING_SECRET;
  if (!secret) throw new Error("installTestAuthEnv() has not run");
  const id = options.id ?? `msg_${randomUUID().replaceAll("-", "")}`;
  const at = options.at ?? new Date();
  const body = JSON.stringify(event);
  const signature = new Webhook(secret).sign(id, at, body);
  return {
    body,
    headers: {
      "svix-id": id,
      "svix-timestamp": String(Math.floor(at.getTime() / 1000)),
      "svix-signature": signature,
    },
  };
}

/** A Clerk `user.*` webhook payload body (snake_case, like the real thing). */
export function clerkUserEvent(
  type: "user.created" | "user.updated" | "user.deleted",
  user: { id: string; email?: string; firstName?: string | null; lastName?: string | null },
): unknown {
  if (type === "user.deleted")
    return { type, object: "event", data: { id: user.id, deleted: true } };
  const emailId = `idn_${user.id}`;
  return {
    type,
    object: "event",
    data: {
      id: user.id,
      primary_email_address_id: emailId,
      email_addresses: [{ id: emailId, email_address: user.email ?? `${user.id}@example.test` }],
      first_name: user.firstName ?? null,
      last_name: user.lastName ?? null,
      image_url: null,
    },
  };
}
