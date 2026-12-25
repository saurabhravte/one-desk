"use client";

import { useAuth } from "@clerk/nextjs";
import { QueryClientProvider } from "@tanstack/react-query";
import { IconoirProvider } from "iconoir-react";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import React, { useLayoutEffect, useState } from "react";
import { Toaster } from "~/components/ui/toaster";

import { createTRPCClient, type ServerRouter } from "@repo/trpc/client";
import { env } from "~/env.js";
import { createQueryClient } from "~/lib/query-client";
import { authRetryLink } from "~/trpc/auth-link";
import { TRPCProvider } from "~/trpc/client";
import { createTRPCHttpBatchClientClient } from "~/trpc/create-client";
import { createSessionBridge } from "~/trpc/session-bridge";

/** One stroke width everywhere; icons scale with text unless a size class is set (DESIGN §4). */
const ICON_DEFAULTS = { strokeWidth: 1.6, width: "1.25em", height: "1.25em" } as const;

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
        createTRPCHttpBatchClientClient({ getToken: bridge.getToken }),
      ],
    }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <NextThemesProvider
        attribute="class"
        defaultTheme="system"
        enableSystem
        disableTransitionOnChange
      >
        <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
          <IconoirProvider iconProps={ICON_DEFAULTS}>
            {children}
            <Toaster />
          </IconoirProvider>
        </TRPCProvider>
      </NextThemesProvider>
    </QueryClientProvider>
  );
};