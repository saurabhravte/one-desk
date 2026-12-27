import { createFileRoute } from "@tanstack/react-router";
import { ThreadView } from "~/components/gmail/thread-view";
import { threadOptions } from "~/hooks/api/gmail";

/** /app/inbox/:threadId (T3.5). Prefetched on hover/focus, so this is usually instant. */
export const Route = createFileRoute("/inbox/$threadId")({
  params: {
    parse: ({ threadId }) => ({
      threadId: /^[A-Za-z0-9_-]{1,64}$/.test(threadId) ? threadId : "invalid",
    }),
    stringify: ({ threadId }) => ({ threadId }),
  },
  loader: ({ context, params }) => {
    // Don't block navigation on Gmail: show the skeleton, then the thread.
    void context.queryClient.prefetchQuery(threadOptions(context.trpc, params.threadId));
  },
  component: Thread,
});

function Thread() {
  const { threadId } = Route.useParams();
  const search = Route.useSearch();
  return <ThreadView key={threadId} threadId={threadId} search={search} />;
}
