/**
 * The auth hand-offs around the main forms (T1.19–T1.21, T1.31): Google's callback
 * page, finishing a Google sign-up that needs a name, and Clerk's session tasks.
 * Every hop keeps a safe `redirect_url`. Clerk is mocked.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Result = { error: unknown };
type Callback = {
  navigateToApp: (params: { session: unknown; decorateUrl: (u: string) => string }) => void;
  navigateToSignIn: () => void;
  navigateToSignUp: () => void;
};

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), params: new URLSearchParams() }));
const clerk = vi.hoisted(() => ({
  callback: null as Callback | null,
  task: undefined as string | undefined,
  signUp: {} as {
    status: string;
    missingFields: string[];
    firstName: string | null;
    lastName: string | null;
    update: ReturnType<typeof vi.fn<(p: Record<string, unknown>) => Promise<Result>>>;
    finalize: ReturnType<typeof vi.fn<(p: Record<string, unknown>) => Promise<Result>>>;
    verifications: { externalAccount: { error: Record<string, unknown> | null } };
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  useSearchParams: () => nav.params,
}));
vi.mock("@clerk/nextjs", () => ({
  HandleSSOCallback: (props: Callback) => {
    clerk.callback = props;
    return null;
  },
  useSignUp: () => ({ signUp: clerk.signUp, fetchStatus: "idle", errors: {} }),
  useSession: () => ({
    session: clerk.task ? { currentTask: { key: clerk.task } } : { currentTask: null },
  }),
  TaskResetPassword: ({ redirectUrlComplete }: { redirectUrlComplete: string }) => (
    <p>Clerk reset-password task → {redirectUrlComplete}</p>
  ),
  TaskSetupMFA: ({ redirectUrlComplete }: { redirectUrlComplete: string }) => (
    <p>Clerk two-step task → {redirectUrlComplete}</p>
  ),
}));

import { ContinueSignUp } from "./continue-sign-up";
import { SessionTasks } from "./session-tasks";
import { SsoCallback } from "./sso-callback";

beforeEach(() => {
  nav.push.mockReset();
  nav.replace.mockReset();
  nav.params = new URLSearchParams();
  clerk.callback = null;
  clerk.task = undefined;
  clerk.signUp = {
    status: "missing_requirements",
    missingFields: ["first_name"],
    firstName: null,
    lastName: null,
    update: vi.fn(async () => ({ error: null })),
    finalize: vi.fn(async () => ({ error: null })),
    verifications: { externalAccount: { error: null } },
  };
});

describe("Google callback page", () => {
  it("says what's happening while Clerk finishes", () => {
    render(<SsoCallback />);
    expect(screen.getByText("Signing you in…")).toBeTruthy();
  });

  it("goes to the destination, or to /sign-in/tasks when Clerk needs something first", () => {
    nav.params = new URLSearchParams({ redirect_url: "/app/inbox" });
    render(<SsoCallback />);
    clerk.callback!.navigateToApp({ session: { currentTask: null }, decorateUrl: (u) => u });
    expect(nav.push).toHaveBeenLastCalledWith("/app/inbox");
    clerk.callback!.navigateToApp({
      session: { currentTask: { key: "reset-password" } },
      decorateUrl: (u) => u,
    });
    expect(nav.push).toHaveBeenLastCalledWith("/sign-in/tasks?redirect_url=%2Fapp%2Finbox");
  });

  it("keeps redirect_url when sending people back to sign in or to finish signing up", () => {
    nav.params = new URLSearchParams({ redirect_url: "/app/calendar" });
    render(<SsoCallback />);
    clerk.callback!.navigateToSignIn();
    expect(nav.replace).toHaveBeenLastCalledWith("/sign-in?redirect_url=%2Fapp%2Fcalendar");
    clerk.callback!.navigateToSignUp();
    expect(nav.replace).toHaveBeenLastCalledWith(
      "/sign-in/continue?redirect_url=%2Fapp%2Fcalendar",
    );
  });

  it("never follows a redirect to another site", () => {
    nav.params = new URLSearchParams({ redirect_url: "https://evil.example/steal" });
    render(<SsoCallback />);
    clerk.callback!.navigateToApp({ session: { currentTask: null }, decorateUrl: (u) => u });
    expect(nav.push).toHaveBeenLastCalledWith("/app");
  });
});

describe("finishing a Google sign-up", () => {
  it("asks for a first name, then saves it and finishes", async () => {
    clerk.signUp.update.mockImplementation(async () => {
      clerk.signUp.status = "complete";
      return { error: null };
    });
    const user = userEvent.setup();
    render(<ContinueSignUp />);
    await user.click(screen.getByRole("button", { name: "Finish creating account" }));
    expect(await screen.findByText("Enter your first name.")).toBeTruthy();
    expect(clerk.signUp.update).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("First name"), "  Priya ");
    await user.click(screen.getByRole("button", { name: "Finish creating account" }));
    await vi.waitFor(() => expect(clerk.signUp.finalize).toHaveBeenCalledOnce());
    expect(clerk.signUp.update).toHaveBeenCalledWith({ firstName: "Priya" });
  });

  it("asks to start over when Clerk still wants more", async () => {
    const user = userEvent.setup();
    render(<ContinueSignUp />);
    await user.type(screen.getByLabelText("First name"), "Priya");
    await user.click(screen.getByRole("button", { name: "Finish creating account" }));
    expect(await screen.findByText(/Start over and try again/)).toBeTruthy();
    expect(clerk.signUp.finalize).not.toHaveBeenCalled();
  });

  it("says why when Google refused the sign-up", () => {
    clerk.signUp.status = "abandoned";
    clerk.signUp.verifications.externalAccount.error = {
      code: "oauth_access_denied",
      message: "vendor text",
      longMessage: "vendor text",
      meta: {},
    };
    render(<ContinueSignUp />);
    expect(screen.getByRole("heading", { name: "Let's start again" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Google sign-in was cancelled.");
  });

  it("offers a fresh start when the sign-up expired or needs fields we don't ask for", () => {
    clerk.signUp.missingFields = ["phone_number"];
    nav.params = new URLSearchParams({ redirect_url: "/app/ai" });
    render(<ContinueSignUp />);
    expect(screen.getByRole("heading", { name: "Let's start again" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Start over" }).getAttribute("href")).toBe(
      "/sign-up?redirect_url=%2Fapp%2Fai",
    );
  });
});

describe("session tasks", () => {
  it("shows Clerk's reset-password task, finishing at the safe destination", () => {
    clerk.task = "reset-password";
    nav.params = new URLSearchParams({ redirect_url: "/app/settings" });
    render(<SessionTasks />);
    expect(screen.getByText("Clerk reset-password task → /app/settings")).toBeTruthy();
  });

  it("shows Clerk's two-step setup task", () => {
    clerk.task = "setup-mfa";
    render(<SessionTasks />);
    expect(screen.getByText("Clerk two-step task → /app")).toBeTruthy();
  });

  it("lets people continue when nothing is pending, never to an auth page", () => {
    nav.params = new URLSearchParams({ redirect_url: "/sign-in" });
    render(<SessionTasks />);
    expect(screen.getByRole("link", { name: "Continue to OneDesk" }).getAttribute("href")).toBe(
      "/app",
    );
  });
});
