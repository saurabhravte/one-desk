import type { Operation, TRPCLink } from "@repo/trpc/client";
import type { ServerRouter } from "@repo/trpc/client";
import { observable, type Unsubscribable } from "@trpc/server/observable";
import { isClientError } from "~/lib/query-client";

/** Operation context flag: the headers function must fetch a fresh session token. */
export const FRESH_TOKEN = "freshToken" as const;

/** Clerk-style token getter (`useAuth().getToken` / `auth().getToken`). */
export type GetToken = (options?: { skipCache?: boolean }) => Promise<string | null>;

export function isUnauthorized(error: unknown): boolean {
  return (
    isClientError(error) && (error.data as { code?: string } | undefined)?.code === "UNAUTHORIZED"
  );
}

export function wantsFreshToken(ops: Operation[]): boolean {
  return ops.some((op) => op.context[FRESH_TOKEN] === true);
}

/** Builds the Authorization header for a request (SECURITY §2). */
export async function authHeaders(
  getToken: GetToken,
  ops: Operation[],
): Promise<Record<string, string>> {
  const token = await getToken(wantsFreshToken(ops) ? { skipCache: true } : undefined);
  return token ? { authorization: `Bearer ${token}` } : {};
}

/**
 * On UNAUTHORIZED, retries the operation ONCE with a freshly minted session token
 * (Clerk tokens live 60 s; a tab woken from sleep holds a stale one). A second
 * UNAUTHORIZED means the session is gone: `onSessionEnded` runs (sign out + go to
 * sign-in) and the error still reaches the caller.
 */
export function authRetryLink(options: { onSessionEnded: () => void }): TRPCLink<ServerRouter> {
  return () =>
    ({ op, next }) =>
      observable((observer) => {
        let current: Unsubscribable | undefined;
        const attempt = (fresh: boolean) => {
          current = next({ ...op, context: { ...op.context, [FRESH_TOKEN]: fresh } }).subscribe({
            next: (value) => observer.next(value),
            error: (error) => {
              if (isUnauthorized(error) && !fresh) {
                attempt(true);
                return;
              }
              if (isUnauthorized(error)) options.onSessionEnded();
              observer.error(error);
            },
            complete: () => observer.complete(),
          });
        };
        attempt(false);
        return () => current?.unsubscribe();
      });
}
