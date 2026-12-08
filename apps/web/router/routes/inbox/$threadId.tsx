import { createFileRoute } from "@tanstack/react-router";
import { ComingSoon } from "~/components/app/coming-soon";

export const Route = createFileRoute("/inbox/$threadId")({
  component: Thread,
});

function Thread() {
  const { threadId } = Route.useParams();
  return (
    <ComingSoon
      title="Email thread"
      phase={3}
      description="Read a conversation and reply in place."
    >
      <p className="text-meta text-muted-foreground">
        Thread <code className="font-mono">{threadId}</code>
      </p>
    </ComingSoon>
  );
}
