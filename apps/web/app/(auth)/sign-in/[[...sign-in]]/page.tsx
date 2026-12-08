import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ContinueSignUp } from "~/components/auth/continue-sign-up";
import { ResetPasswordForm } from "~/components/auth/reset-password-form";
import { SessionTasks } from "~/components/auth/session-tasks";
import { SignInForm } from "~/components/auth/sign-in-form";
import { SsoCallback } from "~/components/auth/sso-callback";

type Params = { "sign-in"?: string[] };

const STEPS = {
  "": { title: "Sign in", Component: SignInForm },
  "reset-password": { title: "Reset your password", Component: ResetPasswordForm },
  "sso-callback": { title: "Signing you in", Component: SsoCallback },
  continue: { title: "Finish creating your account", Component: ContinueSignUp },
  tasks: { title: "One more thing", Component: SessionTasks },
} as const;

function stepFor(segments: string[] | undefined) {
  const key = (segments ?? []).join("/");
  return key in STEPS ? STEPS[key as keyof typeof STEPS] : null;
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const step = stepFor((await params)["sign-in"]);
  return { title: step ? `${step.title} · OneDesk` : "OneDesk" };
}

/** /sign-in, /sign-in/reset-password, /sign-in/sso-callback, /sign-in/continue, /sign-in/tasks */
export default async function SignInPage({ params }: { params: Promise<Params> }) {
  const step = stepFor((await params)["sign-in"]);
  if (!step) notFound();
  // The steps read ?redirect_url= on the client; unknown paths 404 before streaming starts.
  return (
    <Suspense>
      <step.Component />
    </Suspense>
  );
}
