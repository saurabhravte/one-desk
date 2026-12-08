import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SignUpForm } from "~/components/auth/sign-up-form";

type Params = { "sign-up"?: string[] };

export const metadata: Metadata = { title: "Create your account · OneDesk" };

/** /sign-up (the email-code step stays on the same page). */
export default async function SignUpPage({ params }: { params: Promise<Params> }) {
  if ((await params)["sign-up"]?.length) notFound();
  return (
    <Suspense>
      <SignUpForm />
    </Suspense>
  );
}
