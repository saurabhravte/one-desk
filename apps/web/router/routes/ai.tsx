import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AssistantPage } from "~/components/ai/assistant-page";

const searchSchema = z.object({
  session: z.uuid().optional().catch(undefined),
});

/** /app/ai: the assistant (T5.7); `?session=` reopens a conversation. */
export const Route = createFileRoute("/ai")({
  // Every key is returned (undefined when missing or invalid): see MEMORY, gotchas.
  validateSearch: (search): { session: string | undefined } => ({
    session: searchSchema.parse(search).session,
  }),
  component: Assistant,
});

function Assistant() {
  const { session } = Route.useSearch();
  return <AssistantPage key={session ?? "new"} sessionId={session ?? null} />;
}
