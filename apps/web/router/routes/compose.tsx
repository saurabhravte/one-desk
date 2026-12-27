import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ComposePage, type ComposeSearch } from "~/components/compose/compose-page";

/** ?draft=, or ?mode=&message=; anything else in the address is dropped. */
const searchSchema = z.object({
  draft: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,128}$/)
    .optional()
    .catch(undefined),
  mode: z.enum(["reply", "replyAll", "forward"]).optional().catch(undefined),
  message: z.uuid().optional().catch(undefined),
});

/**
 * /app/compose (T3.6). Every key is returned, undefined when invalid: the router
 * spreads these over the raw address, so a dropped key would keep its raw value.
 */
export const Route = createFileRoute("/compose")({
  validateSearch: (search): ComposeSearch => {
    const { draft, mode, message } = searchSchema.parse(search);
    if (draft) return { draft, mode: undefined, message: undefined };
    return mode && message
      ? { draft: undefined, mode, message }
      : { draft: undefined, mode: undefined, message: undefined };
  },
  component: Compose,
});

function Compose() {
  const search = Route.useSearch();
  // A new address (e.g. Undo bringing a draft back) starts a fresh form.
  const key = `${search.draft ?? ""}|${search.mode ?? ""}|${search.message ?? ""}`;
  return <ComposePage key={key} search={search} />;
}
