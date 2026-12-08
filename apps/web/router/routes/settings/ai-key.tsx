import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "~/components/app/coming-soon";

export const Route = createFileRoute("/settings/ai-key")({
  component: () => (
    <ComingSoon
      title="Your AI key"
      phase={5}
      description="Use your own OpenAI, Gemini or Claude key."
    />
  ),
});
