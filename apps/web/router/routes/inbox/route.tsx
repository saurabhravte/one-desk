import { createFileRoute } from "@tanstack/react-router";
import { InboxLayout } from "~/components/gmail/inbox-layout";
import { parseInboxSearch } from "~/components/gmail/views";

/** /app/inbox: list + reading pane (T3.4). ?view= and ?label= are validated. */
export const Route = createFileRoute("/inbox")({
  validateSearch: (search) => parseInboxSearch(search),
  component: Inbox,
});

function Inbox() {
  const search = Route.useSearch();
  return <InboxLayout search={search} />;
}
