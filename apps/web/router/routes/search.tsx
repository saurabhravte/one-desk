import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { SearchPage } from "~/components/search/search-page";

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
  return <SearchPage q={q || undefined} />;
}
