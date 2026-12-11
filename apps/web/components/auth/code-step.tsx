"use client";

import { REGEXP_ONLY_DIGITS } from "input-otp";
import { useEffect, useId, useState } from "react";
import { Button } from "~/components/ui/button";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "~/components/ui/input-otp";
import { Spinner } from "~/components/ui/spinner";
import { codeSchema } from "~/lib/auth/password";
import { FormAlert } from "./form-alert";

const RESEND_COOLDOWN_S = 30;

/**
 * Six-digit code entry (FR-A3) used for email verification, new-device checks,
 * second steps and password resets. Submits on the sixth digit; resend has a
 * cooldown so nobody gets locked out by tapping it repeatedly.
 */
export function CodeStep({
  onSubmit,
  onResend,
  pending,
  error,
  submitLabel = "Continue",
}: {
  onSubmit: (code: string) => void;
  /** Omit when the code can't be re-sent (authenticator app). */
  onResend?: () => Promise<boolean>;
  pending: boolean;
  error: string | null;
  submitLabel?: string;
}) {
  const [code, setCode] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_S);
  const [resent, setResent] = useState(false);
  const labelId = useId();
  const errorId = useId();

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const submit = (value: string) => {
    const parsed = codeSchema.safeParse(value);
    if (!parsed.success) {
      setLocalError(parsed.error.issues[0]?.message ?? "Enter the 6-digit code.");
      return;
    }
    setLocalError(null);
    onSubmit(parsed.data);
  };

  const message = localError ?? error;

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        submit(code);
      }}
    >
      <div className="flex flex-col gap-2">
        <label id={labelId} className="text-label">
          Code
        </label>
        <InputOTP
          maxLength={6}
          pattern={REGEXP_ONLY_DIGITS}
          value={code}
          onChange={setCode}
          onComplete={submit}
          autoFocus
          disabled={pending}
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-labelledby={labelId}
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? errorId : undefined}
        >
          <InputOTPGroup>
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <InputOTPSlot key={index} index={index} className="size-11 text-lg" />
            ))}
          </InputOTPGroup>
        </InputOTP>
        <div id={errorId}>
          <FormAlert message={message} />
        </div>
      </div>

      <Button
        type="submit"
        size="lg"
        className="text-button w-full"
        disabled={pending || code.length !== 6}
      >
        {pending ? <Spinner /> : null}
        {submitLabel}
      </Button>

      {onResend ? (
        <p className="text-label text-muted-foreground" aria-live="polite">
          {resent && cooldown > 0 ? "We sent a new code. " : "Didn't get it? "}
          {cooldown > 0 ? (
            <span>You can send another in {cooldown} s.</span>
          ) : (
            <button
              type="button"
              className="text-primary rounded-sm font-semibold underline-offset-4 outline-offset-2 hover:underline focus-visible:outline-2"
              onClick={async () => {
                setCode("");
                if (await onResend()) {
                  setResent(true);
                  setCooldown(RESEND_COOLDOWN_S);
                }
              }}
            >
              Send a new code
            </button>
          )}
        </p>
      ) : null}
    </form>
  );
}
