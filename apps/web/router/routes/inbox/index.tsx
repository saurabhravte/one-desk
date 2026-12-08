import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "~/components/app/coming-soon";

export const Route = createFileRoute("/inbox/")({
  component: () => (
    <ComingSoon
      title="Inbox"
      phase={3}
      description="Your Gmail messages, sorted by what needs you first."
    />
  ),
});
