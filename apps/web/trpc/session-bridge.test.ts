/**
 * The login loop guard: the app signs out only when Clerk's session is really gone.
 * When the API refuses a session Clerk still vouches for, it says so and stays.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionBridge, SERVER_REFUSED_MESSAGE, type ClerkSession } from "./session-bridge";

const stickyError = vi.fn();
vi.mock("~/lib/notify", () => ({
  notify: { stickyError: (...a: unknown[]) => stickyError(...a) },
}));

function setup(fresh: string | null | Error) {
  const session: ClerkSession = {
    getToken: vi.fn(async () => {
      if (fresh instanceof Error) throw fresh;
      return fresh;
    }),
    signOut: vi.fn(async () => undefined),
  };
  const bridge = createSessionBridge(session, {
    signInUrl: "/sign-in",
    currentPath: () => "/app/inbox?view=unread",
  });
  return { session, bridge };
}

beforeEach(() => stickyError.mockReset());

describe("ending a session after the API refused a fresh token", () => {
  it("signs out and returns to the same page when Clerk has no session either", async () => {
    const { session, bridge } = setup(null);
    await bridge.endSession();
    expect(session.getToken).toHaveBeenCalledWith({ skipCache: true });
    expect(session.signOut).toHaveBeenCalledWith({
      redirectUrl: "/sign-in?redirect_url=%2Fapp%2Finbox%3Fview%3Dunread",
    });
    expect(stickyError).not.toHaveBeenCalled();
  });

  it("treats a failing Clerk as signed out", async () => {
    const { session, bridge } = setup(new Error("offline"));
    await bridge.endSession();
    expect(session.signOut).toHaveBeenCalledTimes(1);
  });

  it("stays signed in and explains when the server refuses a session Clerk still has", async () => {
    const { session, bridge } = setup("fresh.jwt.token");
    await bridge.endSession();
    expect(session.signOut).not.toHaveBeenCalled();
    expect(stickyError).toHaveBeenCalledWith(SERVER_REFUSED_MESSAGE, "server-refused-session");
  });

  it("ends the session once when several requests fail together", async () => {
    const { session, bridge } = setup(null);
    await Promise.all([bridge.endSession(), bridge.endSession(), bridge.endSession()]);
    expect(session.signOut).toHaveBeenCalledTimes(1);
  });
});
