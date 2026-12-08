import type { RouterOutputs } from "@repo/trpc/client";

/** Shapes the dashboard gets from the API (inferred from the tRPC router, never redeclared). */
export type DashboardSummary = RouterOutputs["dashboard"]["summary"];
export type DashboardMail = DashboardSummary["incoming"][number];
export type DashboardMeeting = DashboardSummary["upcoming"][number];
export type GreetingPeriod = DashboardSummary["greeting"]["period"];
