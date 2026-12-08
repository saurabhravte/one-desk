import { clerkMiddleware } from "@clerk/nextjs/server";
import { env } from "~/env.js";

/**
 * Next 16 proxy (formerly middleware). Clerk attaches the session to every request.
 * Signed-out visits to /app/* go to sign-in here, before any rendering; the (app)
 * layout checks again on the server. The API verifies every call on its own, so
 * neither check is the security boundary for data (SECURITY §2).
 */
const isAppPath = (pathname: string) => pathname === "/app" || pathname.startsWith("/app/");

export default clerkMiddleware(
  async (auth, req) => {
    if (isAppPath(req.nextUrl.pathname)) await auth.protect();
  },
  // Our own pages, never Clerk's hosted Account Portal.
  { signInUrl: env.NEXT_PUBLIC_CLERK_SIGN_IN_URL, signUpUrl: env.NEXT_PUBLIC_CLERK_SIGN_UP_URL },
);

export const config = {
  matcher: [
    // Skip Next.js internals and static files, unless found in search params.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Clerk's frontend API routes.
    "/__clerk/(.*)",
  ],
};
