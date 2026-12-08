import { WarningCircle } from "iconoir-react";
import { Alert, AlertDescription } from "~/components/ui/alert";

/** Form-level error (not tied to one field). Announced to screen readers. */
export function FormAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Alert variant="destructive" role="alert">
      <WarningCircle aria-hidden />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
