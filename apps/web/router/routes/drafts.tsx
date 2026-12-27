import { createFileRoute } from "@tanstack/react-router";
import { DraftsPage } from "~/components/compose/drafts-page";

/** /app/drafts: the person's Gmail drafts (T3.2). */
export const Route = createFileRoute("/drafts")({
  component: DraftsPage,
});
