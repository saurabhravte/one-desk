"use client";

import { useAuth } from "@clerk/nextjs";
import { QueryClientProvider } from "@tanstack/react-query";
import React, { useLayoutEffect, useState } from "react";
import { Toaster } from "~/components/ui/toaster";

import { createTRPCClient, type ServerRouter } from "@repo/trpc/client";
import { env } from "~/env.js";
import { createQueryClient } from "~/lib/query-client";
import { authRetryLink } from "~/trpc/auth-link";
import { TRPCProvider } from "~/trpc/client";
import { createAppLinks } from "~/trpc/create-client";
import { createSessionBridge } from "~/trpc/session-bridge";

/** The path to come back to after signing in again. */
function currentPath(): string {
  return `${window.location.pathname}${window.location.search}`;
}

export const GlobalProviders: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { getToken, signOut } = useAuth();
  // One cache per browser tab, with the defaults from ARCHITECTURE §6.
  const [queryClient] = useState(createQueryClient);
  const [bridge] = useState(() =>
    createSessionBridge(
      { getToken, signOut },
      { signInUrl: env.NEXT_PUBLIC_CLERK_SIGN_IN_URL, currentPath },
    ),
  );
  useLayoutEffect(() => bridge.set({ getToken, signOut }), [bridge, getToken, signOut]);

  const [trpcClient] = useState(() =>
    createTRPCClient<ServerRouter>({
      links: [
        authRetryLink({ onSessionEnded: () => void bridge.endSession() }),
        createAppLinks(bridge.getToken),
      ],
    }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        {children}
        <Toaster />
      </TRPCProvider>
    </QueryClientProvider>
  );
};
