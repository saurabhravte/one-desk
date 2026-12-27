import { createFileRoute } from "@tanstack/react-router";
import { RequestsPage } from "~/components/requests/requests-page";

/** /app/requests (T7.3, T7.4). */
export const Route = createFileRoute("/requests")({ component: RequestsPage });
