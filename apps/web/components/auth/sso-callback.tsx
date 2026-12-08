"use client";

import { HandleSSOCallback } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { Spinner } from "~/components/ui/spinner";
import { useAfterAuth } from "~/hooks/use-after-auth";

/** Where Google sends people back to; Clerk decides the next step. */
export function SsoCallback() {
  const router = useRouter();
  const { navigate, withRedirect } = useAfterAuth();
  return (
    <div className="text-muted-foreground flex items-center gap-3" aria-live="polite">
      <Spinner />
      Signing you in…
      <HandleSSOCallback
        navigateToApp={(params) => void navigate(params)}
        navigateToSignIn={() => router.replace(withRedirect("/sign-in"))}
        navigateToSignUp={() => router.replace(withRedirect("/sign-in/continue"))}
      />
    </div>
  );
}
