"use client";

import { GoogleLogo } from "~/components/integrations/brand-logos";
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
      {pending ? <Spinner /> : <GoogleLogo aria-hidden />}
      Continue with Google
    </Button>
  );
}
