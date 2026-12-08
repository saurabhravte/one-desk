"use client";

import { useSuspenseQuery } from "@tanstack/react-query";
import { dashboardSummaryOptions } from "~/hooks/api/dashboard";
import { useTRPC } from "~/trpc/client";
import { GreetingCard } from "./greeting-card";
import { StatCards } from "./stat-cards";
import { SummaryColumns } from "./summary-columns";

/** /app: greeting, stats and the three summary columns, all from dashboard.summary. */
export function DashboardPage() {
  const trpc = useTRPC();
  const { data } = useSuspenseQuery(dashboardSummaryOptions(trpc));
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 sm:p-6">
      <GreetingCard summary={data} />
      <StatCards summary={data} />
      <SummaryColumns summary={data} />
    </div>
  );
}
