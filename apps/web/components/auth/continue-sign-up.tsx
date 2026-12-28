"use client";

import { useSignUp } from "@clerk/nextjs";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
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
import { AuthCard } from "./auth-card";
import { FormAlert } from "./form-alert";

const schema = z.object({
  firstName: z
    .string()
    .trim()
    .min(1, "Enter your first name.")
    .max(100, "Use 100 characters or fewer."),
  lastName: z.string().trim().max(100, "Use 100 characters or fewer."),
});
type Values = z.infer<typeof schema>;

/**
 * A new Google user whose sign-up still misses details (Clerk sends them here from
 * the SSO callback). We only collect names; anything else means starting over.
 */
export function ContinueSignUp() {
  const { signUp, errors, fetchStatus } = useSignUp();
  // Google (or Clerk's bot check) can refuse the sign-up before we see it: say why.
  const callbackError = callbackErrorMessage(
    signUp.verifications.externalAccount.error ?? errors.global?.[0],
  );
  const { navigate, withRedirect } = useAfterAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const busy = fetchStatus === "fetching";
  const missing = signUp.missingFields;
  const supported = missing.every((f) => f === "first_name" || f === "last_name");

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { firstName: signUp.firstName ?? "", lastName: signUp.lastName ?? "" },
  });

  const onSubmit = async (values: Values) => {
    setFormError(null);
    const { error } = await signUp.update({
      firstName: values.firstName,
      ...(values.lastName ? { lastName: values.lastName } : {}),
    });
    if (error) return setFormError(authErrorView(error).message);
    if (signUp.status === "complete") {
      const done = await signUp.finalize({ navigate });
      if (done.error) setFormError(authErrorView(done.error).message);
      return;
    }
    setFormError("We still need a few details. Start over and try again.");
  };

  const startOver = (
    <Link
      className="text-primary rounded-sm font-semibold underline-offset-4 hover:underline"
      href={withRedirect("/sign-up")}
    >
      Start over
    </Link>
  );

  if (signUp.status !== "missing_requirements" || !supported) {
    return (
      <AuthCard
        title="Let's start again"
        description="This sign-up has expired or needs something we can't ask for here."
        footer={startOver}
      >
        {callbackError ? <FormAlert message={callbackError} /> : <span />}
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Almost there"
      description="Tell us your name so we can greet you properly."
      footer={startOver}
    >
      <Form {...form}>
        <form className="flex flex-col gap-5" onSubmit={form.handleSubmit(onSubmit)} noValidate>
          <FormField
            control={form.control}
            name="firstName"
            render={({ field }) => (
              <FormItem>
                <FormLabel>First name</FormLabel>
                <FormControl>
                  <Input {...field} autoComplete="given-name" className="h-10" autoFocus />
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
          <FormAlert message={formError ?? callbackError} />
          <div id="clerk-captcha" />
          <Button type="submit" size="lg" className="text-button w-full" disabled={busy}>
            {busy ? <Spinner /> : null}
            Finish creating account
          </Button>
        </form>
      </Form>
    </AuthCard>
  );
}
