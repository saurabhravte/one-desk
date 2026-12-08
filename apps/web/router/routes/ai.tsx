import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "~/components/app/coming-soon";

export const Route = createFileRoute("/ai")({
  component: () => (
    <ComingSoon
      title="Assistant"
      phase={5}
      description="Ask in plain words; review every action before it runs."
    />
  ),
});
