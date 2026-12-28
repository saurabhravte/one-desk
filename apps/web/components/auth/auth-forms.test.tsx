/**
 * Custom auth screens (T1.19–T1.21): what is sent to Clerk, what the person sees,
 * and that errors land on the right field in plain language. Clerk is mocked.
 */
import { ClerkAPIResponseError, ClerkRuntimeError } from "@clerk/nextjs/errors";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";

type Result = { error: unknown };
type StepFn = (params?: Record<string, unknown>) => Promise<Result>;
type Step = Mock<StepFn>;
type FakeSignIn = {
  status: string;
  supportedSecondFactors: { strategy: string; safeIdentifier?: string }[];
  password: Step;
  create: Step;
  finalize: Step;
  reset: Step;
  sso: Step;
  mfa: { sendEmailCode: Step; verifyEmailCode: Step };
  resetPasswordEmailCode: { sendCode: Step; verifyCode: Step; submitPassword: Step };
};
type FakeSignUp = {
  status: string;
  password: Step;
  sso: Step;
  reset: Step;
  finalize: Step;
  verifications: { sendEmailCode: Step; verifyEmailCode: Step };
};

const ok: Result = { error: null };
const step = (impl: StepFn = async () => ok): Step => vi.fn<StepFn>(impl);
const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), params: new URLSearchParams() }));
const clerk = vi.hoisted(() => ({
  signIn: {} as FakeSignIn,
  signUp: {} as FakeSignUp,
  signInErrors: {} as { global?: unknown[] | null },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  useSearchParams: () => nav.params,
}));
vi.mock("@clerk/nextjs", () => ({
  useSignIn: () => ({ signIn: clerk.signIn, fetchStatus: "idle", errors: clerk.signInErrors }),
  useSignUp: () => ({ signUp: clerk.signUp, fetchStatus: "idle", errors: {} }),
}));

import { ResetPasswordForm } from "./reset-password-form";
import { SignInForm } from "./sign-in-form";
import { SignUpForm } from "./sign-up-form";

function apiError(code: string, paramName?: string, status = 422) {
  return new ClerkAPIResponseError("vendor text", {
    data: [{ code, message: "vendor text", meta: paramName ? { param_name: paramName } : {} }],
    status,
  });
}

/** A fake SignInFuture whose status changes as the flow advances. */
function fakeSignIn(): FakeSignIn {
  const signIn: FakeSignIn = {
    status: "needs_identifier",
    supportedSecondFactors: [],
    password: step(async () => {
      signIn.status = "complete";
      return ok;
    }),
    create: step(),
    finalize: step(),
    reset: step(),
    sso: step(),
    mfa: { sendEmailCode: step(), verifyEmailCode: step() },
    resetPasswordEmailCode: {
      sendCode: step(),
      verifyCode: step(async () => {
        signIn.status = "needs_new_password";
        return ok;
      }),
      submitPassword: step(),
    },
  };
  return signIn;
}

beforeEach(() => {
  clerk.signInErrors = {};
  nav.push.mockReset();
  nav.replace.mockReset();
  nav.params = new URLSearchParams();
  clerk.signIn = fakeSignIn();
});

describe("SignInForm", () => {
  it("signs in with email and password and finishes the session", async () => {
    const user = userEvent.setup();
    render(<SignInForm />);
    await user.type(screen.getByLabelText("Email"), "priya@example.com");
    await user.type(screen.getByLabelText("Password"), "correct horse 1");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(clerk.signIn.finalize).toHaveBeenCalledOnce());
    expect(clerk.signIn.password).toHaveBeenCalledWith({
      emailAddress: "priya@example.com",
      password: "correct horse 1",
    });
  });

  it("asks for missing fields before calling Clerk", async () => {
    const user = userEvent.setup();
    render(<SignInForm />);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Enter your email address.")).toBeTruthy();
    expect(screen.getByText("Enter your password.")).toBeTruthy();
    expect(clerk.signIn.password).not.toHaveBeenCalled();
  });

  it("puts a wrong-password message on the password field", async () => {
    clerk.signIn.password = step(async () => ({
      error: apiError("form_password_incorrect", "password"),
    }));
    const user = userEvent.setup();
    render(<SignInForm />);
    await user.type(screen.getByLabelText("Email"), "priya@example.com");
    await user.type(screen.getByLabelText("Password"), "nope");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByText("That password isn't right. Try again, or reset your password."),
    ).toBeTruthy();
    expect(screen.getByLabelText("Password").getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByText("vendor text")).toBeNull();
    expect(clerk.signIn.finalize).not.toHaveBeenCalled();
  });

  it("shows a lockout as a form alert", async () => {
    clerk.signIn.password = step(async () => ({
      error: new ClerkAPIResponseError("locked", {
        data: [
          { code: "user_locked", message: "locked", meta: { lockout_expires_in_seconds: 600 } },
        ],
        status: 403,
      }),
    }));
    const user = userEvent.setup();
    render(<SignInForm />);
    await user.type(screen.getByLabelText("Email"), "priya@example.com");
    await user.type(screen.getByLabelText("Password"), "whatever1");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect((await screen.findByRole("alert")).textContent).toContain("locked for 10 minutes");
  });

  it("checks a new device with an email code", async () => {
    clerk.signIn.password = step(async () => {
      clerk.signIn.status = "needs_client_trust";
      clerk.signIn.supportedSecondFactors = [
        { strategy: "email_code", safeIdentifier: "p***@example.com" },
      ];
      return ok;
    });
    clerk.signIn.mfa.verifyEmailCode = step(async () => {
      clerk.signIn.status = "complete";
      return ok;
    });
    const user = userEvent.setup();
    render(<SignInForm />);
    await user.type(screen.getByLabelText("Email"), "priya@example.com");
    await user.type(screen.getByLabelText("Password"), "correct1");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "Check it's you" })).toBeTruthy();
    expect(screen.getByText(/p\*\*\*@example.com/)).toBeTruthy();
    expect(clerk.signIn.mfa.sendEmailCode).toHaveBeenCalledOnce();

    await user.keyboard("123456");
    await waitFor(() =>
      expect(clerk.signIn.mfa.verifyEmailCode).toHaveBeenCalledWith({ code: "123456" }),
    );
    await waitFor(() => expect(clerk.signIn.finalize).toHaveBeenCalledOnce());
  });

  it("starts Google sign-in with our callback page and a safe destination", async () => {
    nav.params = new URLSearchParams({ redirect_url: "https://evil.example/steal" });
    const user = userEvent.setup();
    render(<SignInForm />);
    await user.click(screen.getByRole("button", { name: "Continue with Google" }));
    expect(clerk.signIn.sso).toHaveBeenCalledOnce();
    const params = clerk.signIn.sso.mock.calls[0]?.[0] as {
      strategy: string;
      redirectUrl: string;
      redirectCallbackUrl: string;
    };
    expect(params.strategy).toBe("oauth_google");
    expect(params.redirectUrl).toBe(`${window.location.origin}/app`);
    expect(new URL(params.redirectCallbackUrl).pathname).toBe("/sign-in/sso-callback");
  });

  it("says why, when Google sign-in failed on Clerk's side and we were sent back here", () => {
    clerk.signInErrors = {
      global: [new ClerkRuntimeError("vendor text", { code: "captcha_invalid" })],
    };
    render(<SignInForm />);
    expect(screen.getByRole("alert").textContent).toContain(
      "We couldn't check that you're a person.",
    );
  });
});

describe("SignUpForm", () => {
  beforeEach(() => {
    const signUp: FakeSignUp = {
      status: "missing_requirements",
      password: step(),
      sso: step(),
      reset: step(),
      finalize: step(),
      verifications: {
        sendEmailCode: step(),
        verifyEmailCode: step(async () => {
          signUp.status = "complete";
          return ok;
        }),
      },
    };
    clerk.signUp = signUp;
  });

  it("guides the password and refuses a weak one before calling Clerk", async () => {
    const user = userEvent.setup();
    render(<SignUpForm />);
    expect(screen.getByText("Choose a password")).toBeTruthy();
    await user.type(screen.getByLabelText("First name"), "Priya");
    await user.type(screen.getByLabelText("Email"), "priya@example.com");
    await user.type(screen.getByLabelText("Password"), "short");
    expect(screen.getByText("Password strength: Too weak")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      await screen.findByText(/at least 8 characters with a letter and a number/),
    ).toBeTruthy();
    expect(clerk.signUp.password).not.toHaveBeenCalled();
  });

  it("creates the account, verifies the email code and finishes", async () => {
    const user = userEvent.setup();
    render(<SignUpForm />);
    await user.type(screen.getByLabelText("First name"), "Priya");
    await user.type(screen.getByLabelText("Email"), "priya@example.com");
    await user.type(screen.getByLabelText("Password"), "Pebble7Cactus!");
    expect(screen.getByText(/Password strength: (Strong|Very strong)/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeTruthy();
    expect(clerk.signUp.password).toHaveBeenCalledWith({
      emailAddress: "priya@example.com",
      password: "Pebble7Cactus!",
      firstName: "Priya",
    });
    expect(clerk.signUp.verifications.sendEmailCode).toHaveBeenCalledOnce();

    await user.keyboard("654321");
    await waitFor(() =>
      expect(clerk.signUp.verifications.verifyEmailCode).toHaveBeenCalledWith({ code: "654321" }),
    );
    await waitFor(() => expect(clerk.signUp.finalize).toHaveBeenCalledOnce());
  });

  it("explains an email that already has an account", async () => {
    clerk.signUp.password = step(async () => ({
      error: apiError("form_identifier_exists", "email_address"),
    }));
    const user = userEvent.setup();
    render(<SignUpForm />);
    await user.type(screen.getByLabelText("First name"), "Priya");
    await user.type(screen.getByLabelText("Email"), "priya@example.com");
    await user.type(screen.getByLabelText("Password"), "Pebble7Cactus!");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      await screen.findByText("An account with this email already exists. Sign in instead."),
    ).toBeTruthy();
  });
});

describe("ResetPasswordForm", () => {
  it("sends a code, checks it and saves the new password", async () => {
    nav.params = new URLSearchParams({ email: "priya@example.com" });
    clerk.signIn.resetPasswordEmailCode.submitPassword = step(async () => {
      clerk.signIn.status = "complete";
      return ok;
    });
    const user = userEvent.setup();
    render(<ResetPasswordForm />);
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("priya@example.com");
    await user.click(screen.getByRole("button", { name: "Send code" }));

    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeTruthy();
    expect(clerk.signIn.create).toHaveBeenCalledWith({ identifier: "priya@example.com" });
    expect(clerk.signIn.resetPasswordEmailCode.sendCode).toHaveBeenCalledOnce();

    await user.keyboard("111222");
    expect(await screen.findByRole("heading", { name: "Choose a new password" })).toBeTruthy();
    await user.type(screen.getByLabelText("New password"), "Pebble7Cactus!");
    await user.click(screen.getByRole("button", { name: "Save password and sign in" }));

    await waitFor(() =>
      expect(clerk.signIn.resetPasswordEmailCode.submitPassword).toHaveBeenCalledWith({
        password: "Pebble7Cactus!",
        signOutOfOtherSessions: true,
      }),
    );
    await waitFor(() => expect(clerk.signIn.finalize).toHaveBeenCalledOnce());
  });
});
