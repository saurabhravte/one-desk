import type { ServerRouter } from "@repo/trpc/client";
import type { QueryClient } from "@tanstack/react-query";
import type { TRPCOptionsProxy } from "@trpc/tanstack-react-query";

/**
 * What every route's beforeLoad/loader receives. `auth` comes from Clerk once it
 * has loaded; the router is invalidated when it changes (sign-out in another tab).
 */
export type RouterContext = {
  queryClient: QueryClient;
  trpc: TRPCOptionsProxy<ServerRouter>;
  auth: { isSignedIn: boolean };
};

/** The SPA lives under /app; Next owns every other path (ARCHITECTURE §3). */
export const APP_BASEPATH = "/app";

/** Full-page address of sign-in that returns to `returnTo` afterwards. */
export function signInHref(origin: string, returnTo: string): string {
  return `${origin}/sign-in?redirect_url=${encodeURIComponent(returnTo)}`;
}
