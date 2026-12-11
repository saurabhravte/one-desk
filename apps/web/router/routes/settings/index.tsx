import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "~/components/app/coming-soon";
import { SignedInDevices } from "~/components/auth/signed-in-devices";
import { useHealth } from "~/hooks/api/health";
import { QUERY_TIMES } from "~/lib/query-client";
import { useTRPC } from "~/trpc/client";

export const Route = createFileRoute("/settings/")({
  // Loaded before the page shows (and on hover of links to it).
  loader: ({ context }) =>
    context.queryClient.ensureQueryData({
      ...context.trpc.auth.me.queryOptions(),
      ...QUERY_TIMES.account,
    }),
  component: Settings,
});

function Settings() {
  const trpc = useTRPC();
  const { data } = useSuspenseQuery({ ...trpc.auth.me.queryOptions(), ...QUERY_TIMES.account });
  const health = useHealth();
  const status = health.isPending
    ? "Checking…"
    : health.isError
      ? "Can't reach OneDesk right now"
      : "Connected";

  return (
    <ComingSoon
      title="Settings"
      phase={7}
      description="Appearance, calendar, email, assistant, shortcuts and account."
    >
      <dl className="text-label grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
        <dt className="text-muted-foreground">Signed in as</dt>
        <dd>{data.user.email}</dd>
        <dt className="text-muted-foreground">OneDesk servers</dt>
        <dd aria-live="polite">{status}</dd>
      </dl>
      <div className="mt-6">
        <SignedInDevices />
      </div>
    </ComingSoon>
  );
}