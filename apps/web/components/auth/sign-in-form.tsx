"use client";

import { useSignIn } from "@clerk/nextjs";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "~/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "~/components/ui/form";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { useAfterAuth } from "~/hooks/use-after-auth";
import { authErrorView, callbackErrorMessage } from "~/lib/auth/errors";
import { emailSchema } from "~/lib/auth/password";
import { AuthCard, AuthDivider } from "./auth-card";
import { CodeStep } from "./code-step";
import { FormAlert } from "./form-alert";
import { GoogleButton } from "./google-button";
import { PasswordInput } from "./password-input";

const schema = z.object({
  email: emailSchema,
  // Sign-in only checks presence; the rules apply when the password is chosen.
  password: z.string().min(1, "Enter your password."),
});
type Values = z.infer<typeof schema>;

/** The extra step Clerk may ask for after the password. */
type SecondStep = {
  kind: "email_code" | "phone_code" | "totp";
  reason: "new_device" | "two_step";
  hint: string;
};

const SECOND_STEP_COPY: Record<SecondStep["kind"], (hint: string) => string> = {
  email_code: (hint) => `We sent a 6-digit code to ${hint || "your email"}.`,
  phone_code: (hint) => `We sent a 6-digit code to ${hint || "your phone"}.`,
  totp: () => "Enter the 6-digit code from your authenticator app.",
};

export function SignInForm() {
  const { signIn, errors, fetchStatus } = useSignIn();
  // When the Google round trip fails on Clerk's side, the callback page sends people
  // here and Clerk keeps the reason on `errors`: say it until they try something else.
  const callbackError = callbackErrorMessage(errors.global?.[0]);
  const { navigate, target, withRedirect } = useAfterAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const [secondStep, setSecondStep] = useState<SecondStep | null>(null);
  const [googlePending, setGooglePending] = useState(false);
  const busy = fetchStatus === "fetching";

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "" },
  });
  const typedEmail = useWatch({ control: form.control, name: "email" });

  const showError = (error: unknown) => {
    const view = authErrorView(error);
    if (view.field === "email" || view.field === "password")
      form.setError(view.field, { message: view.message });
    else setFormError(view.message);
  };

  const finish = async () => {
    const { error } = await signIn.finalize({ navigate });
    if (error) showError(error);
  };

  /** After the password: done, or one more step (new device / two-step verification). */
  const continueSignIn = async () => {
    if (signIn.status === "complete") return finish();

    if (signIn.status === "needs_client_trust" || signIn.status === "needs_second_factor") {
      const factors = signIn.supportedSecondFactors;
      const order =
        signIn.status === "needs_client_trust"
          ? (["email_code", "phone_code"] as const)
          : (["totp", "phone_code", "email_code"] as const);
      const factor = order.map((s) => factors.find((f) => f.strategy === s)).find(Boolean);
      if (!factor) {
        setFormError(
          "This account needs a sign-in step we don't support yet. Contact support for help.",
        );
        return;
      }
      const kind = factor.strategy as SecondStep["kind"];
      const hint =
        "safeIdentifier" in factor && typeof factor.safeIdentifier === "string"
          ? factor.safeIdentifier
          : "";
      if (kind === "email_code" || kind === "phone_code") {
        const { error } =
          kind === "email_code"
            ? await signIn.mfa.sendEmailCode()
            : await signIn.mfa.sendPhoneCode();
        if (error) return showError(error);
      }
      setSecondStep({
        kind,
        hint,
        reason: signIn.status === "needs_client_trust" ? "new_device" : "two_step",
      });
      return;
    }
    setFormError("We couldn't finish signing you in. Try again.");
  };

  const onSubmit = async (values: Values) => {
    setFormError(null);
    const { error } = await signIn.password({
      emailAddress: values.email,
      password: values.password,
    });
    if (error) return showError(error);
    await continueSignIn();
  };

  const [codeError, setCodeError] = useState<string | null>(null);
  const verifySecondStep = async (code: string) => {
    if (!secondStep) return;
    setCodeError(null);
    const { error } =
      secondStep.kind === "email_code"
        ? await signIn.mfa.verifyEmailCode({ code })
        : secondStep.kind === "phone_code"
          ? await signIn.mfa.verifyPhoneCode({ code })
          : await signIn.mfa.verifyTOTP({ code });
    if (error) return setCodeError(authErrorView(error).message);
    if (signIn.status === "complete") return finish();
    setCodeError("We couldn't finish signing you in. Start over and try again.");
  };

  const resendSecondStep = async () => {
    if (!secondStep || secondStep.kind === "totp") return false;
    const { error } =
      secondStep.kind === "email_code"
        ? await signIn.mfa.sendEmailCode()
        : await signIn.mfa.sendPhoneCode();
    if (error) {
      setCodeError(authErrorView(error).message);
      return false;
    }
    return true;
  };

  const continueWithGoogle = async () => {
    setFormError(null);
    setGooglePending(true);
    const { error } = await signIn.sso({
      strategy: "oauth_google",
      redirectUrl: new URL(target(), window.location.origin).toString(),
      redirectCallbackUrl: new URL(
        withRedirect("/sign-in/sso-callback"),
        window.location.origin,
      ).toString(),
    });
    // On success the browser is already leaving for Google.
    if (error) {
      setGooglePending(false);
      showError(error);
    }
  };

  if (secondStep) {
    return (
      <AuthCard
        title={secondStep.reason === "new_device" ? "Check it's you" : "One more step"}
        description={
          <>
            {secondStep.reason === "new_device" ? "You're signing in on a new device. " : null}
            {SECOND_STEP_COPY[secondStep.kind](secondStep.hint)}
          </>
        }
        footer={
          <button
            type="button"
            className="text-primary rounded-sm font-semibold underline-offset-4 outline-offset-2 hover:underline focus-visible:outline-2"
            onClick={async () => {
              await signIn.reset();
              setSecondStep(null);
              setCodeError(null);
              form.reset({ email: form.getValues("email"), password: "" });
            }}
          >
            Start over
          </button>
        }
      >
        <CodeStep
          onSubmit={verifySecondStep}
          {...(secondStep.kind === "totp" ? {} : { onResend: resendSecondStep })}
          pending={busy}
          error={codeError}
          submitLabel="Sign in"
        />
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Sign in"
      description="Welcome back to your desk."
      footer={
        <>
          New to OneDesk?{" "}
          <Link
            className="text-primary rounded-sm font-semibold underline-offset-4 hover:underline"
            href={withRedirect("/sign-up")}
          >
            Create an account
          </Link>
        </>
      }
    >
      <GoogleButton onClick={continueWithGoogle} pending={googlePending} disabled={busy} />
      <AuthDivider />
      <Form {...form}>
        <form className="flex flex-col gap-5" onSubmit={form.handleSubmit(onSubmit)} noValidate>
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Email</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    className="h-10"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <div className="flex items-center justify-between">
                  <FormLabel>Password</FormLabel>
                  <Link
                    href={withRedirect(
                      `/sign-in/reset-password${typedEmail ? `?email=${encodeURIComponent(typedEmail)}` : ""}`,
                    )}
                    className="text-label text-primary rounded-sm underline-offset-4 hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <FormControl>
                  <PasswordInput {...field} autoComplete="current-password" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormAlert message={formError ?? callbackError} />
          <Button
            type="submit"
            size="lg"
            className="text-button w-full"
            disabled={busy || googlePending}
          >
            {busy ? <Spinner /> : null}
            Sign in
          </Button>
        </form>
      </Form>
    </AuthCard>
  );
}
