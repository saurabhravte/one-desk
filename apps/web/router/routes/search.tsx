import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ComingSoon } from "~/components/app/coming-soon";

/** ?q= is typed and validated; anything else in the address is dropped. */
const searchSchema = z.object({
  q: z.string().trim().max(200).optional().catch(undefined),
});

export const Route = createFileRoute("/search")({
  validateSearch: (search) => searchSchema.parse(search),
  component: Search,
});

function Search() {
  const { q } = Route.useSearch();
  return (
    <ComingSoon title="Search" phase={8} description="Find mail, events and history in one place.">
      {q ? <p className="text-meta text-muted-foreground">You searched for “{q}”.</p> : null}
    </ComingSoon>
  );
}
