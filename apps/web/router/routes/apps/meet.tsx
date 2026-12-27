import { createFileRoute } from "@tanstack/react-router";
import { MeetPage } from "~/components/apps/meet-page";

/** /app/apps/meet: Google Meet (T6.4). */
export const Route = createFileRoute("/apps/meet")({ component: MeetPage });
