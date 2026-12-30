import { isNetworkError } from "./network-error";
import { httpStatusOf, isClientError } from "./query-client";

/**
 * Plain words for a failed request (DESIGN §11). The API already sends a
 * person-friendly message for every error it expects (service errors, rate limits,
 * validation); only unexpected server errors (500) fall back to `fallback`.
 */
export function errorMessage(
  error: unknown,
  fallback = "Something went wrong. Try again.",
): string {
  if (isNetworkError(error))
    return "We couldn't reach the OneDesk server. It may be waking up, so try again in a minute.";
  if (isClientError(error)) {
    const status = httpStatusOf(error);
    if (status !== undefined && status !== 500 && error.message) return error.message;
  }
  return fallback;
}
