import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "~/components/app/coming-soon";

export const Route = createFileRoute("/compose")({
  component: () => (
    <ComingSoon
      title="Write an email"
      phase={3}
      description="Write and send email without leaving your desk."
    />
  ),
});
