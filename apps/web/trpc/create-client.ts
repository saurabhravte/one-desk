import {
  httpBatchStreamLink,
  httpLink,
  httpSubscriptionLink,
  splitLink,
  type ServerRouter,
  type TRPCLink,
} from "@repo/trpc/client";
import { env } from "~/env.js";
import { authHeaders, type GetToken } from "~/trpc/auth-link";

interface CreateTRPCHttpBatchClientClientOpts {
  enableStreaming?: boolean;
  /** Session token source; omit for anonymous calls (health only). */
  getToken?: GetToken;
}

/**
 * HTTP link to the Express API. Bearer-token auth only: no cookies are sent to the
 * API (D15, `credentials` left at the default).
 */
export const createTRPCHttpBatchClientClient = (opts?: CreateTRPCHttpBatchClientClientOpts) => {
  const url = env.NEXT_PUBLIC_API_URL ?? "/trpc";
  const getToken = opts?.getToken;
  if (opts?.enableStreaming) {
    return httpBatchStreamLink({
      url,
      headers: ({ opList }) => (getToken ? authHeaders(getToken, [...opList]) : {}),
    });
  }
  return httpLink({
    url,
    headers: ({ op }) => (getToken ? authHeaders(getToken, [op]) : {}),
  });
};

/**
 * The browser's links (T8.3):
 * - subscriptions (live updates) over server-sent events; EventSource can't send
 *   headers, so the session token goes in tRPC's connection params, fetched fresh for
 *   every (re)connect;
 * - `ai.sendStream` over the streaming link, so the reply arrives word by word;
 * - everything else as before.
 */
export function createAppLinks(getToken: GetToken): TRPCLink<ServerRouter> {
  const url = env.NEXT_PUBLIC_API_URL ?? "/trpc";
  return splitLink({
    condition: (op) => op.type === "subscription",
    true: httpSubscriptionLink({
      url,
      connectionParams: async () => {
        const token = await getToken({ skipCache: true });
        return token ? { token } : {};
      },
    }),
    false: splitLink({
      condition: (op) => op.path === "ai.sendStream",
      true: httpBatchStreamLink({
        url,
        maxItems: 1,
        headers: ({ opList }) => authHeaders(getToken, [...opList]),
      }),
      false: createTRPCHttpBatchClientClient({ getToken }),
    }),
  });
}
