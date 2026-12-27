import { createFileRoute } from "@tanstack/react-router";
import { GithubPage } from "~/components/apps/github-page";

/** /app/apps/github: GitHub (T6.6). */
export const Route = createFileRoute("/apps/github")({ component: GithubPage });
