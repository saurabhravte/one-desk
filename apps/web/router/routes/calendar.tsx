import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "~/components/app/coming-soon";

export const Route = createFileRoute("/calendar")({
  component: () => (
    <ComingSoon
      title="Calendar"
      phase={4}
      description="Your Google Calendar: see, create and change events."
    />
  ),
});
