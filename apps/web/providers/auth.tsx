import { ClerkProvider } from "@clerk/nextjs";
import { env } from "~/env.js";
import { GlobalProviders } from "./global";

/** Clerk plus the data client: for the sign-in pages and the app, not the public pages. */
export function AuthProviders({ children }: { children: React.ReactNode }) {
  return (
    <ClerkProvider
      signInUrl={env.NEXT_PUBLIC_CLERK_SIGN_IN_URL}
      signUpUrl={env.NEXT_PUBLIC_CLERK_SIGN_UP_URL}
      afterSignOutUrl="/"
    >
      <GlobalProviders>{children}</GlobalProviders>
    </ClerkProvider>
  );
}
