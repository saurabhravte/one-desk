/**
 * Test harness for the /app router: the real route tree with memory history and the
 * fake API from ./test-api. Tests first add:
 *   vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);
 *   vi.mock("@clerk/nextjs", async () => (await import("~/router/test-api")).clerkMock);
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, render } from "@testing-library/react";
import { createQueryClient } from "~/lib/query-client";
import { createAppRouter } from "./index";
import { fakeTrpc } from "./test-api";

export { api, fakeSummary, resetApi } from "./test-api";

/** Renders the real route tree at `path`, signed in by default. */
export async function renderApp(path: string, { signedIn = true }: { signedIn?: boolean } = {}) {
  const queryClient = createQueryClient();
  const router = createAppRouter(
    { queryClient, trpc: fakeTrpc, auth: { isSignedIn: signedIn } },
    createMemoryHistory({ initialEntries: [path] }),
  );
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await act(() => router.load());
  return { router, queryClient, ...view };
}
