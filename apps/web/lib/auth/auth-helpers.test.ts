import { ClerkAPIResponseError, ClerkOfflineError, ClerkRuntimeError } from "@clerk/nextjs/errors";
import { describe, expect, it, vi } from "vitest";
import { authErrorView, callbackErrorMessage } from "./errors";
import {
  codeSchema,
  emailSchema,
  PASSWORD_RULES,
  passwordSchema,
  passwordStrength,
} from "./password";
import { DEFAULT_AFTER_AUTH, safeRedirect } from "./redirect";

const ORIGIN = "https://onedesk.app";

function clerkError(
  code: string,
  options: { status?: number; meta?: Record<string, unknown>; retryAfter?: number } = {},
) {
  return new ClerkAPIResponseError("raw vendor message", {
    data: [
      {
        code,
        message: "raw vendor message",
        long_message: "raw vendor long message",
        meta: options.meta ?? {},
      },
    ],
    status: options.status ?? 422,
    ...(options.retryAfter ? { retryAfter: options.retryAfter } : {}),
  });
}

describe("safeRedirect (no open redirects)", () => {
  it.each([
    ["/app/inbox?thread=1#top", "/app/inbox?thread=1#top"],
    [`${ORIGIN}/app/settings`, "/app/settings"],
    ["/app", "/app"],
  ])("keeps our own path %s", (input, expected) => {
    expect(safeRedirect(input, ORIGIN)).toBe(expected);
  });

  it.each([
    null,
    "",
    "https://evil.example/app",
    "//evil.example/app",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "data:text/html,hi",
    "http://onedesk.app/app", // other scheme = other origin
    "/sign-in?redirect_url=/app",
    "/sign-up/continue",
    "/app\n//evil.example",
  ])("falls back to /app for %s", (input) => {
    expect(safeRedirect(input, ORIGIN)).toBe(DEFAULT_AFTER_AUTH);
  });
});

describe("password rules and strength", () => {
  it("lists the three visible rules", () => {
    expect(PASSWORD_RULES.map((r) => r.id)).toEqual(["length", "letter", "number"]);
  });

  it.each([
    ["", 0],
    ["short1", 0],
    ["onlyletters", 0],
    ["12345678", 0],
    ["abcdefg1", 1],
    ["sunny-Harbor-42", 4],
    ["Tr0ub4dour&3xtra!", 4],
  ] as const)("%s scores %i", (password, score) => {
    expect(passwordStrength(password).score).toBe(score);
  });

  it("penalises repeats, sequences and the email name", () => {
    expect(passwordStrength("priya2024abc", "priya@example.com").score).toBeLessThan(
      passwordStrength("violet2024abc", "priya@example.com").score,
    );
    expect(passwordStrength("aaaaaaa1").score).toBe(1);
    expect(passwordStrength("Password1234").score).toBeLessThan(
      passwordStrength("Pebble7Cactus").score,
    );
  });

  it("validates with plain messages", () => {
    expect(passwordSchema.safeParse("abc").error?.issues[0]?.message).toMatch(
      /at least 8 characters/,
    );
    expect(passwordSchema.safeParse("x1".repeat(40)).error?.issues[0]?.message).toMatch(/72/);
    expect(passwordSchema.safeParse("goodpass1").success).toBe(true);
    expect(emailSchema.safeParse("  ").error?.issues[0]?.message).toBe("Enter your email address.");
    expect(emailSchema.safeParse("nope").error?.issues[0]?.message).toBe(
      "Enter a valid email address.",
    );
    expect(codeSchema.safeParse("12a456").success).toBe(false);
    expect(codeSchema.safeParse("123456").success).toBe(true);
  });
});

describe("authErrorView (plain language)", () => {
  it("maps a wrong password to the password field", () => {
    expect(
      authErrorView(clerkError("form_password_incorrect", { meta: { param_name: "password" } })),
    ).toEqual({
      message: "That password isn't right. Try again, or reset your password.",
      field: "password",
    });
  });

  it("maps an unknown email to the email field", () => {
    expect(
      authErrorView(clerkError("form_identifier_not_found", { meta: { param_name: "identifier" } }))
        .field,
    ).toBe("email");
  });

  it("explains a lockout with the wait time", () => {
    const view = authErrorView(
      clerkError("user_locked", { status: 403, meta: { lockout_expires_in_seconds: 1800 } }),
    );
    expect(view.message).toContain("locked for 30 minutes");
    expect(view.field).toBeUndefined();
  });

  it("explains rate limiting", () => {
    expect(
      authErrorView(clerkError("too_many_requests", { status: 429, retryAfter: 90 })).message,
    ).toBe("Too many tries. Wait 2 minutes and try again.");
  });

  it("never shows vendor wording", () => {
    for (const code of ["form_code_incorrect", "something_new_from_clerk", "form_password_pwned"]) {
      const { message } = authErrorView(clerkError(code));
      expect(message).not.toContain("raw vendor");
    }
    expect(authErrorView(new Error("boom")).message).toBe(
      "Something went wrong. Try again in a moment.",
    );
  });

  // Clerk 7's signIn/signUp methods return any ClerkError, not only API responses; the
  // Google round trip fails with these (the cause of the generic message on first sign-in).
  it("reads the code from runtime and offline errors too", () => {
    expect(authErrorView(new ClerkOfflineError("offline")).message).toBe(
      "You seem to be offline. Check your connection and try again.",
    );
    expect(
      authErrorView(new ClerkRuntimeError("vendor text", { code: "captcha_unavailable" })).message,
    ).toBe("We couldn't check that you're a person. Refresh the page and try again.");
  });

  it("reads the plain error Clerk leaves on a failed Google sign-up", () => {
    const refused = {
      code: "oauth_access_denied",
      message: "vendor",
      longMessage: "vendor",
      meta: {},
    };
    expect(callbackErrorMessage(refused)).toBe(
      "Google sign-in was cancelled. Try again when you're ready.",
    );
    expect(
      callbackErrorMessage({ code: "oauth_token_exchange_error", message: "x", meta: {} }),
    ).toBe("Google sign-in didn't finish. Try again, or use your email and password.");
    expect(callbackErrorMessage(null)).toBeNull();
  });

  it("explains a sign-up that Clerk Protect blocked", () => {
    expect(authErrorView(clerkError("action_blocked")).message).toBe(
      "We couldn't finish a security check. Turn off ad or script blockers for this site, refresh, and try again.",
    );
  });

  it("logs the code of anything it can't explain, and nothing else", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      authErrorView(clerkError("brand_new_code"));
      authErrorView(new Error("someone@example.com failed"));
      expect(warn.mock.calls.map((c) => c.join(" "))).toEqual([
        "[auth] Unhandled Clerk error code: brand_new_code",
        "[auth] Unexpected sign-in error: Error",
      ]);
    } finally {
      warn.mockRestore();
    }
  });
});
