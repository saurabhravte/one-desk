import { CheckCircle, WarningTriangle } from "iconoir-react";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import type { IntegrationApp } from "~/hooks/api/integrations";

type Status = IntegrationApp["status"];

/** Words for each status (PRD FR-I2). "Disconnected" reads as "Not connected". */
export const STATUS_LABEL: Record<Status, string> = {
  not_connected: "Not connected",
  disconnected: "Not connected",
  connecting: "Connecting…",
  connected: "Connected",
  needs_reconnect: "Needs reconnecting",
  error: "Something went wrong",
};

/** Status with an icon and words, never colour alone (DESIGN §1). */
export function StatusChip({ status, className }: { status: Status; className?: string }) {
  const label = STATUS_LABEL[status];
  const tone =
    status === "connected"
      ? "text-success"
      : status === "needs_reconnect" || status === "error"
        ? "text-destructive"
        : "text-muted-foreground";
  return (
    <span className={cn("text-meta inline-flex items-center gap-1.5 font-medium", tone, className)}>
      {status === "connected" ? <CheckCircle aria-hidden className="size-4" /> : null}
      {status === "connecting" ? <Spinner aria-hidden className="size-4" /> : null}
      {status === "needs_reconnect" || status === "error" ? (
        <WarningTriangle aria-hidden className="size-4" />
      ) : null}
      {label}
    </span>
  );
}
