import { QueryClient } from "@tanstack/react-query";
import type { TRPCClientError } from "@repo/trpc/client";
import { isNetworkError } from "./network-error";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/**
 * Cache timings per kind of data (ARCHITECTURE §6). Hooks spread the matching entry
 * into their query options; everything else uses the defaults below.
 */
export const QUERY_TIMES = {
  default: { staleTime: 30 * SECOND, gcTime: 10 * MINUTE },
  mailList: { staleTime: 30 * SECOND, gcTime: 30 * MINUTE },
  mailThread: { staleTime: 5 * MINUTE, gcTime: 30 * MINUTE },
  /** gmail.labels: changes rarely. */
  mailLabels: { staleTime: 10 * MINUTE, gcTime: HOUR },
  calendarRange: { staleTime: 60 * SECOND, gcTime: 30 * MINUTE },
  integrations: { staleTime: 5 * MINUTE, gcTime: HOUR },
  history: { staleTime: 30 * SECOND, gcTime: 10 * MINUTE },
  featureRequests: { staleTime: 60 * SECOND, gcTime: 10 * MINUTE },
  /** settings.get, auth.me */
  account: { staleTime: 10 * MINUTE, gcTime: HOUR },
  search: { staleTime: 0, gcTime: 5 * MINUTE },
} as const;

/**
 * True for errors from a tRPC client call. Checks the name, not `instanceof`: the
 * workspace can hold more than one copy of @trpc/client (pnpm peer variants), and an
 * error from one copy isn't an instance of the other's class (MEMORY, gotchas).
 */
export function isClientError(error: unknown): error is TRPCClientError<never> {
  return error instanceof Error && error.name === "TRPCClientError";
}

/** HTTP status of a failed tRPC call, if it has one. */
export function httpStatusOf(error: unknown): number | undefined {
  if (!isClientError(error)) return undefined;
  const status = (error.data as { httpStatus?: unknown } | undefined)?.httpStatus;
  return typeof status === "number" ? status : undefined;
}

/**
 * How often to ask again when the API can't be reached. A free-plan API sleeps when
 * idle and takes up to a minute to wake, so production keeps trying for about that
 * long (12 tries, 5 s apart). Development gives up after one retry, so a stopped
 * API shows its setup hint straight away.
 */
export const NETWORK_RETRIES = process.env.NODE_ENV === "production" ? 12 : 1;
const NETWORK_RETRY_DELAY = 5 * SECOND;

/**
 * Retry policy: network trouble up to `networkRetries` times; server errors once;
 * never 4xx (a bad request, a missing permission or a rate limit won't fix itself
 * by asking again).
 */
export function retryPolicy(networkRetries: number) {
  return (failureCount: number, error: unknown): boolean => {
    if (isNetworkError(error)) return failureCount < networkRetries;
    const status = httpStatusOf(error);
    if (status !== undefined && status >= 400 && status < 500) return false;
    return failureCount < 1;
  };
}

export const shouldRetry = retryPolicy(NETWORK_RETRIES);

/** A steady 5 s between network retries; React Query's usual back-off otherwise. */
export function retryDelay(failureCount: number, error: unknown): number {
  if (isNetworkError(error)) return NETWORK_RETRY_DELAY;
  return Math.min(SECOND * 2 ** failureCount, 30 * SECOND);
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        ...QUERY_TIMES.default,
        refetchOnWindowFocus: true,
        retry: shouldRetry,
        retryDelay,
      },
      mutations: {
        // Sends, deletes and payments are never repeated automatically.
        retry: false,
      },
    },
  });
}
