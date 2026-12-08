import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "~/components/app/coming-soon";

export const Route = createFileRoute("/integrations")({
  component: () => (
    <ComingSoon
      title="Integrations"
      phase={2}
      description="Connect Gmail, Google Calendar and your other work tools."
    />
  ),
});
