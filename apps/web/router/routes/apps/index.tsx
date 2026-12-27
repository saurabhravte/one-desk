import { createFileRoute } from "@tanstack/react-router";
import { AppsHub } from "~/components/apps/apps-hub";

/** /app/apps: every work app in one place (Phase 6). */
export const Route = createFileRoute("/apps/")({ component: AppsHub });
