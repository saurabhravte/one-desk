import { createRootRouteWithContext, Outlet, redirect } from "@tanstack/react-router";
import { AppLayout } from "~/components/app/app-layout";
import { usePresence } from "~/hooks/use-presence";
import { useTimeZoneSync } from "~/hooks/use-time-zone-sync";
import { APP_BASEPATH, signInHref, type RouterContext } from "../context";

/**
 * Root of /app/*. Every route below needs a session: without one, leave the SPA for
 * Next's /sign-in page (a full page load) and come back to the same address after.
 * proxy.ts and the (app) layout check on the server first; this covers a session
 * that ends while the app is open.
 */
export const Route = createRootRouteWithContext<RouterContext>()({
  beforeLoad: ({ context, location }) => {
    if (!context.auth.isSignedIn) {
      throw redirect({
        href: signInHref(window.location.origin, `${APP_BASEPATH}${location.href}`),
      });
    }
  },
  component: AppShell,
});

/** Every signed-in page: the layout, last-seen pings and the browser's time zone. */
function AppShell() {
  usePresence();
  useTimeZoneSync();
  return (
    <AppLayout>
      <Outlet />
    </AppLayout>
  );
}
