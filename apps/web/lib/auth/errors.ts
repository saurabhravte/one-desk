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
};

export function authErrorView(error: unknown): AuthErrorView {
  if (!isClerkAPIResponseError(error)) {
    if (error instanceof TypeError) return { message: MESSAGES.network_error! };
    return { message: GENERIC };
  }
  const first = error.errors[0];
  const code = first?.code ?? "";
  const meta = (first?.meta ?? {}) as { paramName?: string; lockoutExpiresInSeconds?: number };

  if (code === "user_locked") {
    const wait = meta.lockoutExpiresInSeconds;
    return {
      message: wait
        ? `Too many tries. Your account is locked for ${minutes(wait)}. Try again after that, or reset your password.`
        : "Too many tries. Your account is locked for now. Reset your password or contact support.",
    };
  }
  if (error.status === 429 || code === "too_many_requests") {
    const wait = error.retryAfter;
    return {
      message: `Too many tries. Wait ${wait ? minutes(wait) : "a few minutes"} and try again.`,
    };
  }

  const field = meta.paramName ? FIELD_BY_PARAM[meta.paramName] : undefined;
  const message = MESSAGES[code] ?? GENERIC;
  return field ? { message, field } : { message };
}
