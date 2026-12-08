import { createRouter, type RouterHistory } from "@tanstack/react-router";
import { RouteError, RouteNotFound, RoutePending } from "~/components/app/route-states";
import { APP_BASEPATH, type RouterContext } from "./context";
import { routeTree } from "./routeTree.gen";

/** The signed-in app's router (ARCHITECTURE §3). `history` is only passed by tests. */
export function createAppRouter(context: RouterContext, history?: RouterHistory) {
  return createRouter({
    routeTree,
    basepath: APP_BASEPATH,
    // No trailing slashes (Next serves /app/inbox, not /app/inbox/). The dashboard link
    // itself is built as /app/; a reload there gets Next's normal redirect to /app.
    trailingSlash: "never",
    context,
    ...(history ? { history } : {}),
    // Hovering or focusing a link starts its loader; React Query decides freshness.
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    scrollRestoration: true,
    defaultPendingComponent: RoutePending,
    defaultNotFoundComponent: RouteNotFound,
    defaultErrorComponent: RouteError,
  });
}

export type AppRouter = ReturnType<typeof createAppRouter>;

declare module "@tanstack/react-router" {
  interface Register {
    router: AppRouter;
  }
}
