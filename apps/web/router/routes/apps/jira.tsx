import { createFileRoute } from "@tanstack/react-router";
import { JiraPage } from "~/components/apps/jira-page";

/** /app/apps/jira: Jira (T6.7). */
export const Route = createFileRoute("/apps/jira")({ component: JiraPage });
