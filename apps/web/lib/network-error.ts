import { env } from "~/env.js";

const NETWORK_MESSAGES = [
  "Failed to fetch", // Chrome, Edge
  "NetworkError when attempting to fetch resource.", // Firefox
  "Load failed", // Safari
  "fetch failed", // Node / undici
];

/**
 * True when the request never reached the API (server down, wrong URL, CORS
 * refusal, offline). tRPC wraps the browser's TypeError, so check the cause too.
 */
export function isNetworkError(error: unknown): boolean {
  for (let e = error, depth = 0; e instanceof Error && depth < 4; depth++) {
    if (
      e.name === "TypeError" &&
      NETWORK_MESSAGES.some((m) => e instanceof Error && e.message.includes(m))
    )
      return true;
    if (
      e.name === "TRPCClientError" &&
      NETWORK_MESSAGES.some((m) => e instanceof Error && e.message === m)
    )
      return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/** Where the browser sends API calls, and the API's health check (development hint only). */
export function apiAddresses(): { api: string; health: string } {
  const api = env.NEXT_PUBLIC_API_URL ?? "/trpc";
  return { api, health: api.replace(/\/trpc\/?$/, "") + "/health" };
}
