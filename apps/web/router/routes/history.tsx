import { createFileRoute } from "@tanstack/react-router";
import { HistoryPage } from "~/components/history/history-page";

/** /app/history (T7.1, T7.2). */
export const Route = createFileRoute("/history")({ component: HistoryPage });
