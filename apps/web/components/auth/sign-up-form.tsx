"use client";

import { useSignUp } from "@clerk/nextjs";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useId, useState } from "react";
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
import { authErrorView, type AuthField } from "~/lib/auth/errors";
import { emailSchema, passwordSchema } from "~/lib/auth/password";
import { AuthCard, AuthDivider } from "./auth-card";
import { CodeStep } from "./code-step";
import { FormAlert } from "./form-alert";
import { GoogleButton } from "./google-button";
import { PasswordInput } from "./password-input";
import { PasswordStrength } from "./password-strength";

const schema = z.object({
  firstName: z
    .string()
    .trim()
    .min(1, "Enter your first name.")
    .max(100, "Use 100 characters or fewer."),
  lastName: z.string().trim().max(100, "Use 100 characters or fewer."),
  email: emailSchema,
  password: passwordSchema,
});
type Values = z.infer<typeof schema>;
const FORM_FIELDS = new Set<AuthField>(["firstName", "lastName", "email", "password"]);

export function SignUpForm() {
  const { signUp, fetchStatus } = useSignUp();
  const { navigate, target, withRedirect } = useAfterAuth();
  const [step, setStep] = useState<"details" | "verify">("details");
  const [formError, setFormError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [googlePending, setGooglePending] = useState(false);
  const strengthId = useId();
  const busy = fetchStatus === "fetching";

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { firstName: "", lastName: "", email: "", password: "" },
    mode: "onTouched",
  });
  const password = useWatch({ control: form.control, name: "password" });
  const email = useWatch({ control: form.control, name: "email" });

  const showError = (error: unknown) => {
    const view = authErrorView(error);
    if (view.field && FORM_FIELDS.has(view.field)) {
      form.setError(view.field as keyof Values, { message: view.message });
    } else setFormError(view.message);
  };

  const onSubmit = async (values: Values) => {
    setFormError(null);
    const { error } = await signUp.password({
      emailAddress: values.email,
      password: values.password,
      firstName: values.firstName,
      ...(values.lastName ? { lastName: values.lastName } : {}),
    });
    if (error) return showError(error);
    const sent = await signUp.verifications.sendEmailCode();
    if (sent.error) return showError(sent.error);
    setStep("verify");
  };

  const verify = async (code: string) => {
    setCodeError(null);
    const { error } = await signUp.verifications.verifyEmailCode({ code });
    if (error) return setCodeError(authErrorView(error).message);
    if (signUp.status === "complete") {
      const done = await signUp.finalize({ navigate });
      if (done.error) setCodeError(authErrorView(done.error).message);
      return;
    }
    setCodeError("We couldn't finish creating your account. Start over and try again.");
  };

  const resend = async () => {
    const { error } = await signUp.verifications.sendEmailCode();
    if (error) {
      setCodeError(authErrorView(error).message);
      return false;
    }
    return true;
  };

  const continueWithGoogle = async () => {
    setFormError(null);
    setGooglePending(true);
    const { error } = await signUp.sso({
      strategy: "oauth_google",
      redirectUrl: new URL(target(), window.location.origin).toString(),
      redirectCallbackUrl: new URL(
        withRedirect("/sign-in/sso-callback"),
        window.location.origin,
      ).toString(),
    });
    if (error) {
      setGooglePending(false);
      showError(error);
    }
  };

  if (step === "verify") {
    return (
      <AuthCard
        title="Check your email"
        description={
          <>
            We sent a 6-digit code to{" "}
            <span className="text-foreground font-semibold">{form.getValues("email")}</span>. Enter
            it to confirm it&apos;s you.
          </>
        }
        footer={
          <button
            type="button"
            className="text-primary rounded-sm font-semibold underline-offset-4 outline-offset-2 hover:underline focus-visible:outline-2"
            onClick={async () => {
              await signUp.reset();
              setCodeError(null);
              setStep("details");
            }}
          >
            Use a different email
          </button>
        }
      >
        <CodeStep
          onSubmit={verify}
          onResend={resend}
          pending={busy}
          error={codeError}
          submitLabel="Create account"
        />
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Create your account"
      description="One desk for your mail, calendar and tools."
      footer={
        <>
          Already have an account?{" "}
          <Link
            className="text-primary rounded-sm font-semibold underline-offset-4 hover:underline"
            href={withRedirect("/sign-in")}
          >
            Sign in
          </Link>
        </>
      }
    >
      <GoogleButton onClick={continueWithGoogle} pending={googlePending} disabled={busy} />
      <AuthDivider />
      <Form {...form}>
        <form className="flex flex-col gap-5" onSubmit={form.handleSubmit(onSubmit)} noValidate>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="firstName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>First name</FormLabel>
                  <FormControl>
                    <Input {...field} autoComplete="given-name" className="h-10" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="lastName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Last name <span className="text-muted-foreground font-normal">(optional)</span>
                  </FormLabel>
                  <FormControl>
                    <Input {...field} autoComplete="family-name" className="h-10" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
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
                <FormLabel>Password</FormLabel>
                <FormControl>
                  <PasswordInput {...field} autoComplete="new-password" />
                </FormControl>
                <FormMessage />
                {/* Announced through its own live region; FormControl keeps the error link. */}
                <PasswordStrength id={strengthId} password={password} email={email} />
              </FormItem>
            )}
          />
          <FormAlert message={formError} />
          {/* Clerk bot protection renders its challenge here when needed. */}
          <div id="clerk-captcha" />
          <Button
            type="submit"
            size="lg"
            className="text-button w-full"
            disabled={busy || googlePending}
          >
            {busy ? <Spinner /> : null}
            Create account
          </Button>
        </form>
      </Form>
    </AuthCard>
  );
}
