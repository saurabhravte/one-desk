import { isClerkAPIResponseError } from "@clerk/nextjs/errors";

/**
 * Clerk errors → plain language (FR-A6, DESIGN §11): what happened + what to do.
 * Vendor wording never reaches the screen; unknown codes get a generic message.
 */
export type AuthField = "email" | "password" | "code" | "firstName" | "lastName";

export type AuthErrorView = {
  message: string;
  /** The form field the message belongs to, when Clerk names one. */
  field?: AuthField;
};

const GENERIC = "Something went wrong. Try again in a moment.";

function minutes(seconds: number): string {
  const m = Math.max(1, Math.ceil(seconds / 60));
  return m === 1 ? "1 minute" : `${m} minutes`;
}

const FIELD_BY_PARAM: Record<string, AuthField> = {
  identifier: "email",
  email_address: "email",
  password: "password",
  code: "code",
  first_name: "firstName",
  last_name: "lastName",
};

const MESSAGES: Record<string, string> = {
  form_identifier_not_found:
    "We couldn't find an account with that email. Check it, or create an account.",
  form_password_incorrect: "That password isn't right. Try again, or reset your password.",
  form_code_incorrect: "That code didn't match. Check your email and try again.",
  verification_expired: "That code has expired. Send a new one.",
  verification_failed: "That code didn't work. Send a new one and try again.",
  form_identifier_exists: "An account with this email already exists. Sign in instead.",
  form_password_pwned:
    "This password has shown up in a data leak elsewhere. Choose a different one to keep your account safe.",
  form_password_length_too_short: "Use at least 8 characters.",
  form_password_length_too_long: "Use 72 characters or fewer.",
  form_password_not_strong_enough:
    "Choose a stronger password: make it longer or mix in more kinds of characters.",
  form_password_validation_failed:
    "Choose a stronger password: make it longer or mix in more kinds of characters.",
  form_param_format_invalid: "That doesn't look right. Check it and try again.",
  form_param_nil: "Fill in this field.",
  form_param_missing: "Fill in this field.",
  strategy_for_user_invalid: "This account signs in with Google. Use Continue with Google.",
  session_exists: "You're already signed in.",
  identifier_already_signed_in: "You're already signed in.",
  not_allowed_access: "This email can't be used to sign up. Use a different one.",
  captcha_invalid: "We couldn't check that you're a person. Refresh the page and try again.",
  captcha_missing_token: "We couldn't check that you're a person. Refresh the page and try again.",
  oauth_access_denied: "Google sign-in was cancelled. Try again when you're ready.",
  external_account_not_found:
    "We couldn't find an account for that Google login. Create an account first.",
  network_error: "You seem to be offline. Check your connection and try again.",
  clerk_offline: "You seem to be offline. Check your connection and try again.",
  external_account_exists:
    "This Google account is already linked to another OneDesk account. Sign in with that account instead.",
  external_account_missing_refresh_token:
    "Google didn't finish connecting. Try again, and allow access when Google asks.",
  sign_up_mode_restricted:
    "New accounts can't be created right now. Ask for an invitation, or sign in if you already have an account.",
  user_banned: "This account can't sign in. Contact support if you think this is a mistake.",
  // Clerk Protect (its fraud check) stopped the sign-up, e.g. its check couldn't run.
  action_blocked:
    "We couldn't finish a security check. Turn off ad or script blockers for this site, refresh, and try again.",
};

type Meta = { paramName?: string; lockoutExpiresInSeconds?: number };
type ClerkErrorParts = { code: string; meta: Meta; status?: number; retryAfter?: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Clerk 7 hands back three shapes: an API response error (codes in `errors[]`), any
 * other ClerkError (runtime, offline: `clerkError: true` + `code`), and plain API error
 * objects such as `signUp.verifications.externalAccount.error`. All carry a stable code.
 */
function readClerkError(error: unknown): ClerkErrorParts | null {
  if (isClerkAPIResponseError(error)) {
    const first = error.errors[0];
    return {
      code: first?.code ?? "",
      meta: (first?.meta ?? {}) as Meta,
      status: error.status,
      ...(error.retryAfter === undefined ? {} : { retryAfter: error.retryAfter }),
    };
  }
  if (isRecord(error) && typeof error.code === "string") {
    const fromClerk = error.clerkError === true || "longMessage" in error || "meta" in error;
    if (fromClerk)
      return { code: error.code, meta: (isRecord(error.meta) ? error.meta : {}) as Meta };
  }
  return null;
}

/**
 * Codes we have no wording for are logged (the code only: never the message, which can
 * hold an email address, and never a token) so a support check can name the cause.
 */
function logUnknown(code: string) {
  console.warn(`[auth] Unhandled Clerk error code: ${code || "(none)"}`);
}

export function authErrorView(error: unknown): AuthErrorView {
  const parts = readClerkError(error);
  if (!parts) {
    if (error instanceof TypeError) return { message: MESSAGES.network_error! };
    console.warn(
      `[auth] Unexpected sign-in error: ${error instanceof Error ? error.name : typeof error}`,
    );
    return { message: GENERIC };
  }
  const { code, meta } = parts;

  if (code === "user_locked") {
    const wait = meta.lockoutExpiresInSeconds;
    return {
      message: wait
        ? `Too many tries. Your account is locked for ${minutes(wait)}. Try again after that, or reset your password.`
        : "Too many tries. Your account is locked for now. Reset your password or contact support.",
    };
  }
  if (parts.status === 429 || code === "too_many_requests") {
    const wait = parts.retryAfter;
    return {
      message: `Too many tries. Wait ${wait ? minutes(wait) : "a few minutes"} and try again.`,
    };
  }

  const field = meta.paramName ? FIELD_BY_PARAM[meta.paramName] : undefined;
  const message = MESSAGES[code] ?? messageByPrefix(code);
  if (!message) logUnknown(code);
  const text = message ?? GENERIC;
  return field ? { message: text, field } : { message: text };
}

/** Families of codes that share one plain answer. */
function messageByPrefix(code: string): string | undefined {
  if (code.startsWith("oauth_"))
    return "Google sign-in didn't finish. Try again, or use your email and password.";
  if (code.startsWith("captcha_"))
    return "We couldn't check that you're a person. Refresh the page and try again.";
  return undefined;
}

/**
 * The error Clerk leaves behind when the Google round trip fails on its side (the
 * callback page then sends people back to sign-in or sign-up), as plain words.
 */
export function callbackErrorMessage(error: unknown): string | null {
  return error ? authErrorView(error).message : null;
}
