import { createFileRoute } from "@tanstack/react-router";
import { RoutePending } from "~/components/app/route-states";
import { AiKeyPage } from "~/components/settings/ai-key-page";
import { aiProvidersOptions } from "~/hooks/api/ai";

/** /app/settings/ai-key: your own OpenAI, Gemini or Claude key (T5.3). */
export const Route = createFileRoute("/settings/ai-key")({
  loader: ({ context }) => context.queryClient.ensureQueryData(aiProvidersOptions(context.trpc)),
  pendingComponent: RoutePending,
  component: AiKeyPage,
});
