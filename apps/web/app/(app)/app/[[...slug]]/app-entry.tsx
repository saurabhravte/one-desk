"use client";

import dynamic from "next/dynamic";
import { RoutePending } from "~/components/app/route-states";

/**
 * The TanStack Router app runs in the browser only: it reads window.location and the
 * Clerk session. Loaded as its own chunk so public pages never download it.
 */
const AppRoot = dynamic(() => import("~/router/app-root"), {
  ssr: false,
  loading: () => <RoutePending />,
});

export function AppEntry() {
  return <AppRoot />;
}
