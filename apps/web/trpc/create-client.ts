import { httpBatchStreamLink, httpLink } from "@repo/trpc/client";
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
