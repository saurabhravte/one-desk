/**
 * The /app router (T1.28, ARCHITECTURE §3): deep links resolve under the /app
 * basepath, unknown addresses show "not found", search params are validated,
 * loaders prefetch through React Query, and the guard sends signed-out people to
 * sign-in with a way back.
 */
import { isRedirect } from "@tanstack/react-router";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { signInHref } from "./context";
import { Route as RootRoute } from "./routes/__root";
import { api, fakeConversation, renderApp, resetApi, setMailbox } from "./testing";

vi.mock("~/trpc/client", async () => (await import("./test-api")).trpcClientMock);
vi.mock("@clerk/nextjs", async () => (await import("./test-api")).clerkMock);

const at = renderApp;

beforeEach(() => {
  resetApi();
});

describe("deep links under /app", () => {
  it.each([
    ["/app", "Good morning, Priya"],
    ["/app/inbox", "Inbox"],
    ["/app/compose", "New message"],
    ["/app/drafts", "Drafts"],
    ["/app/calendar?date=2026-12-24&view=month", "December 2026"],
    ["/app/integrations", "Connect apps"],
    ["/app/ai", "Assistant"],
    ["/app/history", "History"],
    ["/app/requests", "Feature requests"],
    ["/app/search", "Search"],
    ["/app/settings/ai-key", "Your AI key"],
    ["/app/settings/billing", "Plan and billing"],
  ])("%s shows %s", async (path, heading) => {
    await at(path);
    expect(await screen.findByRole("heading", { level: 1, name: heading })).toBeTruthy();
  });

  it("passes route params through", async () => {
    setMailbox([fakeConversation({ threadId: "thread_abc123", subject: "Deep-linked thread" })]);
    await at("/app/inbox/thread_abc123");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Deep-linked thread" }),
    ).toBeTruthy();
    expect(api.gmailThread).toHaveBeenCalledWith({ threadId: "thread_abc123" });
  });

  it("validates search params", async () => {
    await at("/app/search?q=%20invoice%20&junk=1");
    const box = await screen.findByRole<HTMLInputElement>("searchbox", {
      name: "Search mail and events",
    });
    expect(box.value).toBe("invoice");
    await waitFor(() =>
      expect(api.searchQuery).toHaveBeenCalledWith(expect.objectContaining({ text: "invoice" })),
    );
  });

  it("opens a draft from its link", async () => {
    await at("/app/compose?draft=r-123");
    expect(await screen.findByRole("heading", { level: 1, name: "New message" })).toBeTruthy();
    expect(api.openDraft).toHaveBeenCalledWith({ draftId: "r-123" });
  });

  it("ignores a draft id that isn't one", async () => {
    await at("/app/compose?draft=..%2Fetc");
    expect(await screen.findByRole("heading", { level: 1, name: "New message" })).toBeTruthy();
    expect(api.openDraft).not.toHaveBeenCalled();
  });

  it("shows a friendly page for an unknown address", async () => {
    await at("/app/nope/still-nope");
    expect(await screen.findByRole("heading", { name: "We couldn't find that page" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to your desk" }).getAttribute("href")).toBe(
      "/app/",
    );
  });
});

describe("loaders and links", () => {
  it("loads the account before showing Settings", async () => {
    await at("/app/settings");
    expect(await screen.findByText("priya@example.com")).toBeTruthy();
    expect(api.me).toHaveBeenCalledOnce();
  });

  it("preloads a route's data before it is opened", async () => {
    const { router } = await at("/app");
    await router.preloadRoute({ to: "/settings" });
    expect(api.me).toHaveBeenCalledOnce();
  });

  it("links carry the /app basepath and navigate without leaving the SPA", async () => {
    const user = userEvent.setup();
    const { router } = await at("/app");
    const column = await screen.findByRole("region", { name: "Incoming mail" });
    const link = within(column).getByRole("link", { name: "Connect Gmail" });
    expect(link.getAttribute("href")).toBe("/app/integrations");
    await user.click(link);
    expect(await screen.findByRole("heading", { level: 1, name: "Connect apps" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/integrations");
  });
});

describe("session guard", () => {
  it("sends a signed-out visitor to sign-in with the full /app address to return to", () => {
    const beforeLoad = RootRoute.options.beforeLoad as (opts: unknown) => void;
    let thrown: unknown;
    try {
      beforeLoad({
        context: { auth: { isSignedIn: false } },
        location: { href: "/inbox/t_1?tab=all" },
      });
    } catch (error) {
      thrown = error;
    }
    expect(isRedirect(thrown)).toBe(true);
    const href = (thrown as { options: { href: string } }).options.href;
    expect(href).toBe(signInHref(window.location.origin, "/app/inbox/t_1?tab=all"));
    expect(new URL(href).searchParams.get("redirect_url")).toBe("/app/inbox/t_1?tab=all");
  });

  it("lets a signed-in visitor through", () => {
    const beforeLoad = RootRoute.options.beforeLoad as (opts: unknown) => void;
    expect(() =>
      beforeLoad({ context: { auth: { isSignedIn: true } }, location: { href: "/" } }),
    ).not.toThrow();
  });
});
