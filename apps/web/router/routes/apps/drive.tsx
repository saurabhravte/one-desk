import { createFileRoute } from "@tanstack/react-router";
import { DrivePage } from "~/components/apps/drive-page";

/** /app/apps/drive: Google Drive (T6.1). */
export const Route = createFileRoute("/apps/drive")({ component: DrivePage });
