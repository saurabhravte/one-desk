import { auth } from "@clerk/nextjs/server";
import { AuthProviders } from "~/providers/auth";

/**
 * Everything under /app needs a session. proxy.ts already redirects; this server
 * check covers anything that reaches rendering without it.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, redirectToSignIn } = await auth();
  if (!isAuthenticated) return redirectToSignIn();
  return <AuthProviders>{children}</AuthProviders>;
}
