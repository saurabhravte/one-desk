/**
 * The /app router (T1.28, ARCHITECTURE §3): deep links resolve under the /app
 * basepath, unknown addresses show "not found", search params are validated,
 * loaders prefetch through React Query, and the guard sends signed-out people to
 * sign-in with a way back.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, isRedirect, RouterProvider } from "@tanstack/react-router";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createQueryClient } from "~/lib/query-client";
import { signInHref, type RouterContext } from "./context";
import { createAppRouter } from "./index";
import { Route as RootRoute } from "./routes/__root";

/** A fake tRPC options proxy for the two queries the shell uses. */
function fakeTrpc(
  me = vi.fn(async () => ({ sessionId: "sess_1", user: { email: "priya@example.com" } })),
) {
  const options = (key: string, queryFn: () => Promise<unknown>) => () => ({
    queryKey: [key],
    queryFn,
  });
  return {
    me,
    trpc: {
      auth: { me: { queryOptions: options("auth.me", me) } },
      health: {
        getHealth: { queryOptions: options("health", async () => ({ status: "healthy" })) },
      },
    } as unknown as RouterContext["trpc"],
  };
}

type Options = { signedIn?: boolean; me?: ReturnType<typeof vi.fn> };

// Components call useTRPC(); they get the same fake the router context uses.
let currentTrpc: RouterContext["trpc"];
vi.mock("~/trpc/client", () => ({ useTRPC: () => currentTrpc }));

/** Renders the real route tree at `path` (memory history), as a signed-in user by default. */
async function at(path: string, options: Options = {}) {
  const queryClient = createQueryClient();
  const fake = fakeTrpc(options.me as never);
  currentTrpc = fake.trpc;
  const router = createAppRouter(
    { queryClient, trpc: fake.trpc, auth: { isSignedIn: options.signedIn ?? true } },
    createMemoryHistory({ initialEntries: [path] }),
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await act(() => router.load());
  return { router, me: fake.me };
}

describe("deep links under /app", () => {
  it.each([
    ["/app", "Your desk"],
    ["/app/inbox", "Inbox"],
    ["/app/compose", "Write an email"],
    ["/app/calendar", "Calendar"],
    ["/app/integrations", "Integrations"],
    ["/app/ai", "Assistant"],
    ["/app/history", "History"],
    ["/app/requests", "Feature requests"],
    ["/app/search", "Search"],
    ["/app/settings/ai-key", "Your AI key"],
    ["/app/settings/billing", "Billing"],
  ])("%s shows %s", async (path, heading) => {
    await at(path);
    expect(await screen.findByRole("heading", { level: 1, name: heading })).toBeTruthy();
  });

  it("passes route params through", async () => {
    await at("/app/inbox/thread_abc123");
    expect(await screen.findByRole("heading", { name: "Email thread" })).toBeTruthy();
    expect(screen.getByText("thread_abc123")).toBeTruthy();
  });

  it("validates search params", async () => {
    await at("/app/search?q=%20invoice%20&junk=1");
    expect(await screen.findByText("You searched for “invoice”.")).toBeTruthy();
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
    const { me } = await at("/app/settings");
    expect(await screen.findByText("priya@example.com")).toBeTruthy();
    expect(me).toHaveBeenCalledOnce();
  });

  it("links carry the /app basepath and preload their route on hover", async () => {
    const { me } = await at("/app");
    const link = await screen.findByRole("link", { name: "Settings" });
    expect(link.getAttribute("href")).toBe("/app/settings");
    await userEvent.hover(link);
    await vi.waitFor(() => expect(me).toHaveBeenCalledOnce());
  });

  it("navigates without leaving the SPA", async () => {
    const user = userEvent.setup();
    const { router } = await at("/app");
    await user.click(await screen.findByRole("link", { name: "Calendar" }));
    expect(await screen.findByRole("heading", { name: "Calendar" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/calendar");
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
