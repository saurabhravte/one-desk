"use client";

import { useSignIn } from "@clerk/nextjs";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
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
import { authErrorView } from "~/lib/auth/errors";
import { emailSchema, passwordSchema } from "~/lib/auth/password";
import { AuthCard } from "./auth-card";
import { CodeStep } from "./code-step";
import { FormAlert } from "./form-alert";
import { PasswordInput } from "./password-input";
import { PasswordStrength } from "./password-strength";

const emailForm = z.object({ email: emailSchema });
const passwordForm = z.object({ password: passwordSchema, signOutOthers: z.boolean() });

/** Forgot password → code by email → new password (FR-A5). */
export function ResetPasswordForm() {
  const { signIn, fetchStatus } = useSignIn();
  const { navigate, withRedirect } = useAfterAuth();
  const params = useSearchParams();
  const [step, setStep] = useState<"email" | "code" | "password">("email");
  const [formError, setFormError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const strengthId = useId();
  const busy = fetchStatus === "fetching";

  const first = useForm<z.infer<typeof emailForm>>({
    resolver: zodResolver(emailForm),
    defaultValues: { email: params.get("email") ?? "" },
  });
  const second = useForm<z.infer<typeof passwordForm>>({
    resolver: zodResolver(passwordForm),
    defaultValues: { password: "", signOutOthers: true },
    mode: "onTouched",
  });
  const newPassword = useWatch({ control: second.control, name: "password" });

  const sendCode = async ({ email }: z.infer<typeof emailForm>) => {
    setFormError(null);
    const created = await signIn.create({ identifier: email });
    if (created.error) {
      const view = authErrorView(created.error);
      if (view.field === "email") first.setError("email", { message: view.message });
      else setFormError(view.message);
      return;
    }
    const sent = await signIn.resetPasswordEmailCode.sendCode();
    if (sent.error) return setFormError(authErrorView(sent.error).message);
    setStep("code");
  };

  const verify = async (code: string) => {
    setCodeError(null);
    const { error } = await signIn.resetPasswordEmailCode.verifyCode({ code });
    if (error) return setCodeError(authErrorView(error).message);
    if (signIn.status === "needs_new_password") setStep("password");
    else setCodeError("We couldn't check that code. Send a new one and try again.");
  };

  const resend = async () => {
    const { error } = await signIn.resetPasswordEmailCode.sendCode();
    if (error) {
      setCodeError(authErrorView(error).message);
      return false;
    }
    return true;
  };

  const savePassword = async (values: z.infer<typeof passwordForm>) => {
    setFormError(null);
    const { error } = await signIn.resetPasswordEmailCode.submitPassword({
      password: values.password,
      signOutOfOtherSessions: values.signOutOthers,
    });
    if (error) {
      const view = authErrorView(error);
      if (view.field === "password") second.setError("password", { message: view.message });
      else setFormError(view.message);
      return;
    }
    if (signIn.status === "complete") {
      const done = await signIn.finalize({ navigate });
      if (done.error) setFormError(authErrorView(done.error).message);
      return;
    }
    // e.g. two-step verification is on: the password is saved, sign in normally.
    setFormError("Your password is updated. Sign in with it to continue.");
  };

  const backToSignIn = (
    <Link
      className="text-primary rounded-sm font-semibold underline-offset-4 hover:underline"
      href={withRedirect("/sign-in")}
    >
      Back to sign in
    </Link>
  );

  if (step === "code") {
    return (
      <AuthCard
        title="Check your email"
        description={
          <>
            If <span className="text-foreground font-semibold">{first.getValues("email")}</span> has
            an account, we sent it a 6-digit code.
          </>
        }
        footer={backToSignIn}
      >
        <CodeStep onSubmit={verify} onResend={resend} pending={busy} error={codeError} />
      </AuthCard>
    );
  }

  if (step === "password") {
    return (
      <AuthCard title="Choose a new password" footer={backToSignIn}>
        <Form {...second}>
          <form
            className="flex flex-col gap-5"
            onSubmit={second.handleSubmit(savePassword)}
            noValidate
          >
            <FormField
              control={second.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>New password</FormLabel>
                  <FormControl>
                    <PasswordInput {...field} autoComplete="new-password" autoFocus />
                  </FormControl>
                  <FormMessage />
                  <PasswordStrength
                    id={strengthId}
                    password={newPassword}
                    email={first.getValues("email")}
                  />
                </FormItem>
              )}
            />
            <FormField
              control={second.control}
              name="signOutOthers"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center gap-3">
                  <FormControl>
                    <Checkbox
                      checked={field.value}
                      onCheckedChange={(v) => field.onChange(v === true)}
                    />
                  </FormControl>
                  <FormLabel className="font-normal">Sign out of other devices</FormLabel>
                </FormItem>
              )}
            />
            <FormAlert message={formError} />
            <Button type="submit" size="lg" className="text-button w-full" disabled={busy}>
              {busy ? <Spinner /> : null}
              Save password and sign in
            </Button>
          </form>
        </Form>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Reset your password"
      description="Enter your email and we'll send you a code to set a new password."
      footer={backToSignIn}
    >
      <Form {...first}>
        <form className="flex flex-col gap-5" onSubmit={first.handleSubmit(sendCode)} noValidate>
          <FormField
            control={first.control}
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
                    autoFocus
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormAlert message={formError} />
          <Button type="submit" size="lg" className="text-button w-full" disabled={busy}>
            {busy ? <Spinner /> : null}
            Send code
          </Button>
        </form>
      </Form>
    </AuthCard>
  );
}
