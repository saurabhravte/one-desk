/**
 * Typed service errors (RULES §4). Services throw these; one tRPC error formatter
 * maps them to TRPC codes and plain-language messages (packages/trpc/server/trpc.ts).
 * `userMessage` is shown to people; `message` is for logs and never sent to clients.
 */
export type AppErrorCode =
  | "NOT_FOUND"
  | "BAD_REQUEST"
  | "CONFLICT"
  | "TOO_MANY_REQUESTS"
  | "PRECONDITION_FAILED"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "BAD_GATEWAY"
  | "SERVICE_UNAVAILABLE";

export abstract class AppError extends Error {
  abstract readonly code: AppErrorCode;
  readonly userMessage: string;

  constructor(message: string, userMessage: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
    this.userMessage = userMessage;
  }
}

/** Missing OR not owned by the caller (never reveal which: SECURITY §10). */
export class NotFoundError extends AppError {
  readonly code = "NOT_FOUND";
  constructor(what = "item", options?: { cause?: unknown }) {
    super(`${what} not found`, "We couldn't find that. It may have been removed.", options);
  }
}

export class ValidationError extends AppError {
  readonly code = "BAD_REQUEST";
  constructor(
    message: string,
    userMessage = "Something in that request isn't right. Check it and try again.",
  ) {
    super(message, userMessage);
  }
}

export class ConflictError extends AppError {
  readonly code = "CONFLICT";
  constructor(message: string, userMessage = "That already exists.") {
    super(message, userMessage);
  }
}

export class RateLimitedError extends AppError {
  readonly code = "TOO_MANY_REQUESTS";
  constructor(
    message = "rate limited",
    userMessage = "Too many tries. Wait a minute and try again.",
  ) {
    super(message, userMessage);
  }
}

export class UnauthorizedError extends AppError {
  readonly code = "UNAUTHORIZED";
  constructor(message = "unauthorized") {
    super(message, "Please sign in again.");
  }
}

export class ForbiddenError extends AppError {
  readonly code = "FORBIDDEN";
  constructor(message = "forbidden", userMessage = "You can't do that.") {
    super(message, userMessage);
  }
}

/** `app` is a display name such as "Gmail". */
export class IntegrationNotConnectedError extends AppError {
  readonly code = "PRECONDITION_FAILED";
  constructor(readonly app: string) {
    super(`${app} is not connected`, `Connect ${app} first.`);
  }
}

export class ReconnectRequiredError extends AppError {
  readonly code = "PRECONDITION_FAILED";
  constructor(
    readonly app: string,
    options?: { cause?: unknown },
  ) {
    super(`${app} needs reconnecting`, `Reconnect ${app} to keep going.`, options);
  }
}

/** A feature whose server-side setup (keys, config) is missing on this deployment. */
export class NotConfiguredError extends AppError {
  readonly code = "SERVICE_UNAVAILABLE";
  constructor(feature: string, userMessage: string) {
    super(`${feature} is not configured`, userMessage);
  }
}

export class UpstreamError extends AppError {
  readonly code = "BAD_GATEWAY";
  constructor(
    readonly app: string,
    options?: { cause?: unknown },
  ) {
    super(`${app} request failed`, `We couldn't reach ${app}. Try again.`, options);
  }
}

export class AiUnavailableError extends AppError {
  readonly code = "PRECONDITION_FAILED";
  constructor(message = "no usable AI key") {
    super(message, "Add your AI key or upgrade to Pro to use the assistant.");
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}