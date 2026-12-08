"use client";

import { useAuth } from "@clerk/nextjs";
import { useQueryClient } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { RoutePending } from "~/components/app/route-states";
import { useTRPC } from "~/trpc/client";
import { createAppRouter } from "./index";

/**
 * Mounts the TanStack Router app for every /app/* URL (client only). Waits for Clerk
 * so the route guard sees the real session, then re-checks routes whenever it changes.
 */
export default function AppRoot() {
  const { isLoaded, isSignedIn } = useAuth();
  const queryClient = useQueryClient();
  const trpc = useTRPC();
  const [router] = useState(() =>
    createAppRouter({ queryClient, trpc, auth: { isSignedIn: false } }),
  );
  const signedIn = isSignedIn === true;

  useEffect(() => {
    if (isLoaded) void router.invalidate();
  }, [isLoaded, signedIn, router]);

  if (!isLoaded) return <RoutePending />;
  return <RouterProvider router={router} context={{ auth: { isSignedIn: signedIn } }} />;
}
