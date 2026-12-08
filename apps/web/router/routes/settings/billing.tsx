import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "~/components/app/coming-soon";

export const Route = createFileRoute("/settings/billing")({
  component: () => (
    <ComingSoon title="Billing" phase={7} description="Your plan, usage and payments." />
  ),
});
