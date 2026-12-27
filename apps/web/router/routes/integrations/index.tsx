import { createFileRoute } from "@tanstack/react-router";
import { RoutePending } from "~/components/app/route-states";
import { IntegrationsPage } from "~/components/integrations/integrations-page";
import { integrationsOptions } from "~/hooks/api/integrations";

/** /app/integrations: Connect apps (T2.4, PRD FR-I1–I4). */
export const Route = createFileRoute("/integrations/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(integrationsOptions(context.trpc)),
  pendingComponent: RoutePending,
  component: IntegrationsPage,
});
