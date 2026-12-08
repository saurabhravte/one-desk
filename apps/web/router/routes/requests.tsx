import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "~/components/app/coming-soon";

export const Route = createFileRoute("/requests")({
  component: () => (
    <ComingSoon
      title="Feature requests"
      phase={7}
      description="Suggest and vote on what we build next."
    />
  ),
});
