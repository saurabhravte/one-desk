/**
 * Transport-agnostic request context. It only carries the raw bearer token; the
 * token is verified lazily (once) by `protectedProcedure`, so public procedures
 * (health) never pay for it and every failure becomes a generic UNAUTHORIZED.
 * Express passes the Authorization header; the SSE subscription link (T8.3) passes
 * the token from connectionParams.
 */
import { authService, userService } from "./services";

export type AuthContext = {
  /** Internal user id (users.id); the ONLY user id services ever receive. */
  userId: string;
  clerkId: string;
  sessionId: string;
  role: "user" | "admin";
  expiresAt: number;
};

export function bearerToken(header: string | string[] | undefined): string | null {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(value.trim());
  return match?.[1] ?? null;
}

export function createContextFromToken(token: string | null, requestId?: string) {
  let auth: Promise<AuthContext> | undefined;
  return {
    requestId: requestId ?? null,
    /** Verifies the token once per request and resolves (or creates) the user. */
    getAuth(): Promise<AuthContext> {
      auth ??= (async () => {
        const session = await authService.verify(token);
        const user = await userService.resolveFromClerk(session.clerkId);
        return { ...session, ...user };
      })();
      return auth;
    },
  };
}

type HeaderBag = { headers: Record<string, string | string[] | undefined>; id?: string };

/** Express (tRPC + OpenAPI) adapter. */
export async function createContext({ req }: { req: HeaderBag }) {
  return createContextFromToken(bearerToken(req.headers.authorization), req.id);
}

export type Context = Awaited<ReturnType<typeof createContext>>;
