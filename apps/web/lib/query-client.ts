import { QueryClient } from "@tanstack/react-query";
import { TRPCClientError } from "@repo/trpc/client";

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
  calendarRange: { staleTime: 60 * SECOND, gcTime: 30 * MINUTE },
  integrations: { staleTime: 5 * MINUTE, gcTime: HOUR },
  history: { staleTime: 30 * SECOND, gcTime: 10 * MINUTE },
  featureRequests: { staleTime: 60 * SECOND, gcTime: 10 * MINUTE },
  /** settings.get, auth.me */
  account: { staleTime: 10 * MINUTE, gcTime: HOUR },
  search: { staleTime: 0, gcTime: 5 * MINUTE },
} as const;

/** HTTP status of a failed tRPC call, if it has one. */
export function httpStatusOf(error: unknown): number | undefined {
  if (!(error instanceof TRPCClientError)) return undefined;
  const status = (error.data as { httpStatus?: unknown } | undefined)?.httpStatus;
  return typeof status === "number" ? status : undefined;
}

/**
 * Retry once for network trouble and server errors; never for 4xx (a bad request,
 * a missing permission or a rate limit won't fix itself by asking again).
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  const status = httpStatusOf(error);
  if (status !== undefined && status >= 400 && status < 500) return false;
  return failureCount < 1;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        ...QUERY_TIMES.default,
        refetchOnWindowFocus: true,
        retry: shouldRetry,
      },
      mutations: {
        // Sends, deletes and payments are never repeated automatically.
        retry: false,
      },
    },
  });
}
