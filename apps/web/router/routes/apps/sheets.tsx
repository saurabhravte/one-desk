import { createFileRoute } from "@tanstack/react-router";
import { SheetsPage } from "~/components/apps/sheets-page";

/** /app/apps/sheets: Google Sheets (T6.2). */
export const Route = createFileRoute("/apps/sheets")({ component: SheetsPage });
