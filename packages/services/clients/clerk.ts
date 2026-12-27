/**
 * Clerk backend client and Svix webhook verification. The ONLY file that imports
 * `@clerk/backend` or `svix` (RULES §1). Everything Clerk-specific is normalised here.
 */
import { createClerkClient, verifyToken } from "@clerk/backend";
import { Webhook } from "svix";
import { env } from "../env";
import { CLERK_SESSION_TOKEN_CATEGORY } from "./clerk-token";

export const clerkClient = createClerkClient({ secretKey: env.CLERK_SECRET_KEY });

export type ClerkSessionClaims = {
  sub: string;
  sid: string;
  iss: string;
  azp?: string;
  exp: number;
  nbf?: number;
  iat?: number;
};

export type ClerkVerifyResult =
  { ok: true; claims: ClerkSessionClaims } | { ok: false; reason: string };

function headerCategory(token: string): unknown {
  try {
    const header: unknown = JSON.parse(
      Buffer.from(token.split(".")[0] ?? "", "base64url").toString("utf8"),
    );
    return typeof header === "object" && header !== null && "cat" in header
      ? header.cat
      : undefined;
  } catch {
    return undefined;
  }
}

/** Clerk's reason code from a TokenVerificationError, else a generic one. */
function clerkReason(error: unknown): string {
  return error instanceof Error && "reason" in error && typeof error.reason === "string"
    ? error.reason
    : "token-invalid";
}

/**
 * The web addresses whose session tokens the API accepts (the token's `azp`): the
 * origin of WEB_URL. In development, the same port on `localhost` and `127.0.0.1` too,
 * since both reach a local dev server.
 */
export function authorizedOrigins(webUrl: string, nodeEnv: string): string[] {
  const url = new URL(webUrl);
  const origins = [url.origin];
  if (nodeEnv !== "production" && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) {
    for (const host of ["localhost", "127.0.0.1"]) {
      const other = new URL(url.origin);
      other.hostname = host;
      if (!origins.includes(other.origin)) origins.push(other.origin);
    }
  }
  return origins;
}

/**
 * The `azp` (the web address a session token was made for), read WITHOUT verifying, only
 * to explain a rejection in the log. It's an origin, not a secret.
 */
export function unverifiedAzp(token: string): string | null {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"),
    );
    if (typeof payload?.azp !== "string") return null;
    return new URL(payload.azp).origin;
  } catch {
    return null;
  }
}

/**
 * Verifies a Clerk session JWT without a network call (PEM `jwtKey`).
 * We require the session-token category; `verifyToken` checks the RS256 signature, exp, nbf
 * (with skew), azp, aud and iss. The exported `verifyToken` THROWS the first
 * verification error (legacy return), so this wrapper never lets it escape: every
 * failure becomes `{ ok: false }` and turns into a 401, never a 500.
 */
export async function verifyClerkSessionToken(token: string): Promise<ClerkVerifyResult> {
  // verifyToken also accepts JWT-template tokens signed by the same instance; only
  // real session tokens may open a session here.
  if (headerCategory(token) !== CLERK_SESSION_TOKEN_CATEGORY)
    return { ok: false, reason: "not-session-token" };
  try {
    const claims = await verifyToken(token, {
      jwtKey: env.CLERK_JWT_KEY,
      authorizedParties: authorizedOrigins(env.WEB_URL, env.NODE_ENV),
      issuer: env.CLERK_ISSUER,
      clockSkewInMs: 5000,
      ...(env.CLERK_JWT_AUDIENCE ? { audience: env.CLERK_JWT_AUDIENCE } : {}),
    });
    if (!claims) return { ok: false, reason: "token-invalid" };
    return { ok: true, claims: claims as unknown as ClerkSessionClaims };
  } catch (error) {
    return { ok: false, reason: clerkReason(error) };
  }
}

export type ClerkUserProfile = {
  clerkId: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  imageUrl: string | null;
};

type ClerkEmail = { id: string; emailAddress?: string; email_address?: string };
type ClerkUserLike = {
  id: string;
  primaryEmailAddressId?: string | null;
  primary_email_address_id?: string | null;
  emailAddresses?: ClerkEmail[];
  email_addresses?: ClerkEmail[];
  firstName?: string | null;
  first_name?: string | null;
  lastName?: string | null;
  last_name?: string | null;
  imageUrl?: string | null;
  image_url?: string | null;
};

/** Normalises a Clerk user from the Backend API (camelCase) or a webhook (snake_case). */
export function toClerkUserProfile(user: ClerkUserLike): ClerkUserProfile {
  const emails = user.emailAddresses ?? user.email_addresses ?? [];
  const primaryId = user.primaryEmailAddressId ?? user.primary_email_address_id;
  const primary = emails.find((e) => e.id === primaryId) ?? emails[0];
  const email = primary?.emailAddress ?? primary?.email_address;
  if (!email) throw new Error(`Clerk user ${user.id} has no email address`);
  return {
    clerkId: user.id,
    email,
    firstName: user.firstName ?? user.first_name ?? null,
    lastName: user.lastName ?? user.last_name ?? null,
    imageUrl: user.imageUrl ?? user.image_url ?? null,
  };
}

export async function getClerkUser(clerkId: string): Promise<ClerkUserProfile> {
  return toClerkUserProfile(await clerkClient.users.getUser(clerkId));
}

/** Deletes the Clerk user; "already gone" counts as success. */
export async function deleteClerkUser(clerkId: string): Promise<void> {
  try {
    await clerkClient.users.deleteUser(clerkId);
  } catch (error) {
    if (isClerkNotFound(error)) return;
    throw error;
  }
}

export type ClerkSessionSummary = {
  id: string;
  clerkUserId: string;
  status: string;
  lastActiveAt: Date;
  createdAt: Date;
  device: {
    browser: string | null;
    deviceType: string | null;
    isMobile: boolean;
    city: string | null;
    country: string | null;
  };
};

type ClerkSessionLike = {
  id: string;
  userId: string;
  status: string;
  lastActiveAt: number;
  createdAt: number;
  latestActivity?:
    | {
        browserName?: string | undefined;
        browserVersion?: string | undefined;
        deviceType?: string | undefined;
        isMobile: boolean;
        city?: string | undefined;
        country?: string | undefined;
      }
    | undefined;
};

function toSessionSummary(session: ClerkSessionLike): ClerkSessionSummary {
  const activity = session.latestActivity;
  const browser = activity?.browserName
    ? `${activity.browserName}${activity.browserVersion ? ` ${activity.browserVersion}` : ""}`
    : null;
  return {
    id: session.id,
    clerkUserId: session.userId,
    status: session.status,
    lastActiveAt: new Date(session.lastActiveAt),
    createdAt: new Date(session.createdAt),
    device: {
      browser,
      deviceType: activity?.deviceType ?? null,
      isMobile: activity?.isMobile ?? false,
      city: activity?.city ?? null,
      country: activity?.country ?? null,
    },
  };
}

export async function listActiveClerkSessions(clerkId: string): Promise<ClerkSessionSummary[]> {
  const { data } = await clerkClient.sessions.getSessionList({ userId: clerkId, status: "active" });
  return data.map(toSessionSummary);
}

/** Returns null when the session doesn't exist. */
export async function getClerkSession(sessionId: string): Promise<ClerkSessionSummary | null> {
  try {
    return toSessionSummary(await clerkClient.sessions.getSession(sessionId));
  } catch (error) {
    if (isClerkNotFound(error)) return null;
    throw error;
  }
}

export async function revokeClerkSession(sessionId: string): Promise<void> {
  await clerkClient.sessions.revokeSession(sessionId);
}

function isClerkNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && "status" in error && error.status === 404;
}

export type ClerkWebhookEvent = { type: string; data: Record<string, unknown> };

/**
 * Verifies a Clerk (Svix) webhook against the RAW request body: svix-id,
 * svix-timestamp (5-minute tolerance) and svix-signature. Throws on any failure.
 */
/** Svix headers as they arrive over HTTP: any of them may be missing. */
export type SvixHeaders = {
  "svix-id"?: string | undefined;
  "svix-timestamp"?: string | undefined;
  "svix-signature"?: string | undefined;
};

export function verifyClerkWebhook(
  rawBody: string,
  headers: SvixHeaders,
  secret: string,
): ClerkWebhookEvent & { svixId: string } {
  const svixId = headers["svix-id"];
  const timestamp = headers["svix-timestamp"];
  const signature = headers["svix-signature"];
  if (!svixId || !timestamp || !signature) throw new Error("missing svix headers");
  new Webhook(secret).verify(rawBody, {
    "svix-id": svixId,
    "svix-timestamp": timestamp,
    "svix-signature": signature,
  });
  const event = JSON.parse(rawBody) as ClerkWebhookEvent;
  if (typeof event?.type !== "string" || typeof event.data !== "object" || event.data === null) {
    throw new Error("unexpected webhook payload");
  }
  return { ...event, svixId };
}
