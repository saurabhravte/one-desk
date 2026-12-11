/**
 * Bearer client (T1.25, SECURITY §2): every call carries the session token; a 401
 * is retried once with a fresh token; a second 401 ends the session.
 */
import { createTRPCClient, type ServerRouter } from "@repo/trpc/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authRetryLink, isUnauthorized, type GetToken } from "~/trpc/auth-link";
import { createTRPCHttpBatchClientClient } from "~/trpc/create-client";

const ok = () =>
  new Response(JSON.stringify({ result: { data: { status: "healthy" } } }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
const unauthorized = () =>
  new Response(
    JSON.stringify({
      error: {
        message: "Please sign in again.",
        code: -32001,
        data: { code: "UNAUTHORIZED", httpStatus: 401 },
      },
    }),
    { status: 401, headers: { "content-type": "application/json" } },
  );

/** Fake API: accepts only `Bearer <valid>`; records the Authorization header of each call. */
function stubApi(valid: string | null) {
  const seen: (string | null)[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get("authorization");
      seen.push(auth);
      return valid !== null && auth === `Bearer ${valid}` ? ok() : unauthorized();
    }),
  );
  return seen;
}

function client(getToken: GetToken, onSessionEnded = vi.fn()) {
  return {
    onSessionEnded,
    api: createTRPCClient<ServerRouter>({
      links: [authRetryLink({ onSessionEnded }), createTRPCHttpBatchClientClient({ getToken })],
    }),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("bearer tRPC client", () => {
  it("sends the session token as a Bearer header", async () => {
    const seen = stubApi("tok_1");
    const getToken = vi.fn<GetToken>(async () => "tok_1");
    const { api } = client(getToken);
    await expect(api.auth.me.query()).resolves.toEqual({ status: "healthy" });
    expect(seen).toEqual(["Bearer tok_1"]);
    expect(getToken).toHaveBeenCalledWith(undefined);
  });

  it("retries once with a fresh token after a 401", async () => {
    const seen = stubApi("fresh");
    const getToken = vi.fn<GetToken>(async (options) => (options?.skipCache ? "fresh" : "stale"));
    const { api, onSessionEnded } = client(getToken);
    await expect(api.auth.me.query()).resolves.toEqual({ status: "healthy" });
    expect(seen).toEqual(["Bearer stale", "Bearer fresh"]);
    expect(getToken).toHaveBeenLastCalledWith({ skipCache: true });
    expect(onSessionEnded).not.toHaveBeenCalled();
  });

  it("ends the session after a second 401 and passes the error on", async () => {
    const seen = stubApi(null);
    const { api, onSessionEnded } = client(async () => "revoked");
    const error = await api.auth.me.query().catch((e: unknown) => e);
    expect(isUnauthorized(error)).toBe(true);
    expect(seen).toHaveLength(2);
    expect(onSessionEnded).toHaveBeenCalledOnce();
  });

  it("does not retry other errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: {
                message: "Not found.",
                code: -32004,
                data: { code: "NOT_FOUND", httpStatus: 404 },
              },
            }),
            { status: 404, headers: { "content-type": "application/json" } },
          ),
      ),
    );
    const { api, onSessionEnded } = client(async () => "tok");
    await expect(api.auth.me.query()).rejects.toThrow("Not found.");
    expect(fetch).toHaveBeenCalledOnce();
    expect(onSessionEnded).not.toHaveBeenCalled();
  });

  it("sends no Authorization header when signed out", async () => {
    const seen = stubApi("x");
    const { api } = client(async () => null);
    await api.health.getHealth.query().catch(() => undefined);
    expect(seen[0]).toBeNull();
  });
});
