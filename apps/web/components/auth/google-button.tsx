"use client";

import { Google } from "iconoir-react";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

/** "Continue with Google" (FR-A1). The caller starts the Clerk SSO redirect. */
export function GoogleButton({
  onClick,
  pending,
  disabled,
}: {
  onClick: () => void;
  pending: boolean;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="lg"
      className="text-button w-full"
      onClick={onClick}
      disabled={disabled || pending}
    >
      {pending ? <Spinner /> : <Google aria-hidden />}
      Continue with Google
    </Button>
  );
}
