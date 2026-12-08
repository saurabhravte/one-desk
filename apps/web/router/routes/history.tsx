import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "~/components/app/coming-soon";

export const Route = createFileRoute("/history")({
  component: () => (
    <ComingSoon
      title="History"
      phase={7}
      description="Everything you and the assistant did, in one timeline."
    />
  ),
});
