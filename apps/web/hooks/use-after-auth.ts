"use client";

import type { useSignIn } from "@clerk/nextjs";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { safeRedirect } from "~/lib/auth/redirect";

/** Clerk's `finalize({ navigate })` callback type, taken from the SDK. */
export type FinalizeNavigate = NonNullable<
  NonNullable<Parameters<ReturnType<typeof useSignIn>["signIn"]["finalize"]>[0]>["navigate"]
>;

/** Where to send someone once Clerk has a session for them. */
export function useAfterAuth() {
  const router = useRouter();
  const params = useSearchParams();
  const redirectParam = params.get("redirect_url");

  const target = useCallback(
    () => safeRedirect(redirectParam, window.location.origin),
    [redirectParam],
  );

  const go = useCallback(
    (url: string) => {
      // decorateUrl may return an absolute URL (Safari cookie refresh): full load then.
      if (/^https?:\/\//.test(url)) window.location.assign(url);
      else router.push(url);
    },
    [router],
  );

  const navigate = useCallback<FinalizeNavigate>(
    async ({ session, decorateUrl }) => {
      // A pending session (e.g. Clerk asks for a password reset) finishes on /sign-in/tasks.
      if (session?.currentTask) {
        router.push(`/sign-in/tasks?redirect_url=${encodeURIComponent(target())}`);
        return;
      }
      go(decorateUrl(target()));
    },
    [go, router, target],
  );

  /** Keeps `redirect_url` when moving between auth pages. */
  const withRedirect = useCallback(
    (path: string) => {
      if (!redirectParam) return path;
      const separator = path.includes("?") ? "&" : "?";
      return `${path}${separator}redirect_url=${encodeURIComponent(redirectParam)}`;
    },
    [redirectParam],
  );

  return { navigate, target, withRedirect };
}
