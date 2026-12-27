import { createFileRoute } from "@tanstack/react-router";
import { BillingPage } from "~/components/billing/billing-page";

/** /app/settings/billing (T7.5b). */
export const Route = createFileRoute("/settings/billing")({ component: BillingPage });
