/**
 * AuthService: the ONE place that handles session JWTs (SECURITY §2), plus the
 * signed-in person's session list and revocation.
 */
import { logger } from "@repo/logger";
import {
  getClerkSession,
  listActiveClerkSessions,
  revokeClerkSession,
  verifyClerkSessionToken,
  type ClerkSessionSummary,
  authorizedOrigins,
  unverifiedAzp,
} from "../clients/clerk";
import { env } from "../env";
import type HistoryService from "../history";
import { withUserTx } from "../utils/db-context";
import { NotFoundError, UnauthorizedError, ValidationError } from "../utils/errors";
import type { AuthSession } from "./model";

export type VerifiedSession = {
  clerkId: string;
  sessionId: string;
  /** ms since epoch; SSE streams close when this passes */
  expiresAt: number;
};

const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/** Reads only the JOSE header, to refuse `alg: none` / unexpected algorithms early. */
function headerAlg(token: string): string | null {
  try {
    const header = JSON.parse(
      Buffer.from(token.split(".")[0] ?? "", "base64url").toString("utf8"),
    ) as {
      alg?: unknown;
    };
    return typeof header.alg === "string" ? header.alg : null;
  } catch {
    return null;
  }
}

function toAuthSession(session: ClerkSessionSummary, currentSessionId: string): AuthSession {
  return {
    id: session.id,
    isCurrent: session.id === currentSessionId,
    lastActiveAt: session.lastActiveAt.toISOString(),
    createdAt: session.createdAt.toISOString(),
    device: session.device,
  };
}

class AuthService {
  constructor(private readonly history: HistoryService) {}

  /**
   * Verifies a Clerk session token: shape, RS256 only, then Clerk's verifyToken
   * (signature, exp, nbf, azp, aud, iss), then our own iss/sub/sid checks.
   * Any failure → UnauthorizedError with a generic message; the reason is logged at
   * debug level and the token never is.
   */
  async verify(token: string | undefined | null): Promise<VerifiedSession> {
    const fail = (reason: string): never => {
      // Expired or missing tokens are routine (the web retries with a fresh one). Anything
      // else usually means a setup problem, so say so where the person running OneDesk
      // looks: the reason and a hint, never the token.
      if (ROUTINE_REJECTIONS.has(reason)) {
        logger.debug("Session token rejected", { reason });
      } else {
        logger.warn("Session token rejected", {
          reason,
          hint: rejectionHint(reason),
          ...(reason === "token-invalid-authorized-parties" && token
            ? {
                tokenMadeFor: unverifiedAzp(token),
                accepted: authorizedOrigins(env.WEB_URL, env.NODE_ENV),
              }
            : {}),
        });
      }
      throw new UnauthorizedError(`invalid session token: ${reason}`);
    };
    if (!token) return fail("missing");
    if (token.length > 8192 || !JWT_SHAPE.test(token)) return fail("malformed");
    if (headerAlg(token) !== "RS256") return fail("unexpected-alg");

    const result = await verifyClerkSessionToken(token);
    if (!result.ok) return fail(result.reason);
    const { claims } = result;
    if (claims.iss !== env.CLERK_ISSUER) return fail("wrong-issuer");
    if (typeof claims.sub !== "string" || !claims.sub) return fail("missing-sub");
    if (typeof claims.sid !== "string" || !claims.sid) return fail("missing-sid");
    if (typeof claims.exp !== "number") return fail("missing-exp");
    return { clerkId: claims.sub, sessionId: claims.sid, expiresAt: claims.exp * 1000 };
  }

  async listSessions(clerkId: string, currentSessionId: string): Promise<AuthSession[]> {
    const sessions = await listActiveClerkSessions(clerkId);
    return sessions
      .map((s) => toAuthSession(s, currentSessionId))
      .sort(
        (a, b) =>
          Number(b.isCurrent) - Number(a.isCurrent) || b.lastActiveAt.localeCompare(a.lastActiveAt),
      );
  }

  /** Signs out another device. The current one uses "Sign out" instead. */
  async revokeSession(
    auth: { userId: string; clerkId: string; sessionId: string },
    sessionId: string,
  ): Promise<void> {
    if (sessionId === auth.sessionId) {
      throw new ValidationError(
        "cannot revoke current session",
        "To sign out of this device, use Sign out.",
      );
    }
    const session = await getClerkSession(sessionId);
    // Someone else's session looks exactly like a missing one (SECURITY §10).
    if (!session || session.clerkUserId !== auth.clerkId) throw new NotFoundError("session");

    await revokeClerkSession(sessionId);
    const where = [session.device.browser, session.device.city].filter(Boolean).join(", ");
    await withUserTx(auth.userId, (tx) =>
      this.history.log(tx, auth.userId, {
        action: "session_revoked",
        source: "user",
        summary: where ? `Signed out a device (${where})` : "Signed out a device",
        entityType: "session",
        entityId: sessionId,
      }),
    );
  }
}

/** Rejections that happen in normal use and need no attention. */
const ROUTINE_REJECTIONS = new Set(["missing", "token-expired"]);

/** What to check, for rejections that point at the setup. */
export function rejectionHint(reason: string): string {
  switch (reason) {
    case "token-invalid-authorized-parties":
      return "The web app runs at a different address than WEB_URL in the API's .env (often a different port when 3000 was busy). Make them match and restart the API.";
    case "token-not-active-yet":
    case "token-iat-in-the-future":
      return "This computer's clock is ahead of the real time. Turn on automatic time sync and sign in again.";
    case "token-invalid-signature":
    case "token-invalid":
      return "CLERK_JWT_KEY in the API's .env doesn't belong to the Clerk app the web uses. Copy the JWT public key from the same Clerk app (SETUP §4).";
    case "wrong-issuer":
    case "token-invalid-issuer":
      return "CLERK_ISSUER in the API's .env doesn't match the Clerk app the web uses (SETUP §4).";
    default:
      return "Check the Clerk settings in the API's .env against the web's (SETUP §4).";
  }
}

export default AuthService;
