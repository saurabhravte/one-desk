import { notify } from "~/lib/notify";
import type { GetToken } from "./auth-link";

export type ClerkSession = {
  getToken: GetToken;
  signOut: (options: { redirectUrl: string }) => Promise<unknown>;
};

export const SERVER_REFUSED_MESSAGE =
  "You're signed in, but OneDesk's server didn't accept it, so some things won't load. " +
  "Try again in a minute. If you run OneDesk yourself, the API's terminal says what to fix " +
  "(usually WEB_URL or the clock).";

/**
 * Holds Clerk's latest getToken/signOut for a tRPC client that is created once
 * (updated in a layout effect, before any child's data-fetching effect).
 *
 * `endSession` runs when the API refused even a freshly minted token. If Clerk can
 * still mint one, the session is fine and the SERVER is refusing it (wrong WEB_URL,
 * clock, keys): signing out would only bring the person back here, in a loop. So we
 * say so and stay. Only when Clerk has no session either do we sign out and go to
 * sign-in. Concurrent failures end the session once.
 */
export function createSessionBridge(
  initial: ClerkSession,
  options: { signInUrl: string; currentPath: () => string },
) {
  let session = initial;
  let ending: Promise<void> | null = null;
  return {
    set(next: ClerkSession) {
      session = next;
    },
    getToken: ((tokenOptions) => session.getToken(tokenOptions)) satisfies GetToken,
    endSession(): Promise<void> {
      ending ??= (async () => {
        let fresh: string | null = null;
        try {
          fresh = await session.getToken({ skipCache: true });
        } catch {
          fresh = null;
        }
        if (fresh) {
          notify.stickyError(SERVER_REFUSED_MESSAGE, "server-refused-session");
          ending = null;
          return;
        }
        await session.signOut({
          redirectUrl: `${options.signInUrl}?redirect_url=${encodeURIComponent(options.currentPath())}`,
        });
      })();
      return ending;
    },
  };
}
