import { createFileRoute } from "@tanstack/react-router";
import { DashboardPage } from "~/components/dashboard/dashboard-page";
import { DashboardSkeleton } from "~/components/dashboard/dashboard-skeleton";
import { dashboardSummaryOptions } from "~/hooks/api/dashboard";

/** /app: the home page after sign-in (PRD FR-D1). */
export const Route = createFileRoute("/")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(dashboardSummaryOptions(context.trpc)),
  pendingComponent: DashboardSkeleton,
  component: DashboardPage,
});
