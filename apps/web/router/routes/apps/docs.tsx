import { createFileRoute } from "@tanstack/react-router";
import { DocsPage } from "~/components/apps/docs-page";

/** /app/apps/docs: Google Docs (T6.3). */
export const Route = createFileRoute("/apps/docs")({ component: DocsPage });
