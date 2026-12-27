import { createFileRoute } from "@tanstack/react-router";
import { SlackPage } from "~/components/apps/slack-page";

/** /app/apps/slack: Slack (T6.5). */
export const Route = createFileRoute("/apps/slack")({ component: SlackPage });
