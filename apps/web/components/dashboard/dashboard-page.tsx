"use client";

import { useSuspenseQuery } from "@tanstack/react-query";
import { dashboardSummaryOptions } from "~/hooks/api/dashboard";
import { useTRPC } from "~/trpc/client";
import { ActivityCard } from "./activity-card";
import { DashboardHeader } from "./dashboard-header";
import { MailTable } from "./mail-table";
import { OnboardingChecklist } from "./onboarding-checklist";
import { MeetingsCard, MissedCard } from "./side-cards";
import { StatCards } from "./stat-cards";

/** /app, laid out like reference B: heading, KPI row, chart, table, side cards. */
export function DashboardPage() {
  const trpc = useTRPC();
  const { data } = useSuspenseQuery(dashboardSummaryOptions(trpc));
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-7xl flex-col gap-6 px-4 pb-10 sm:px-6">
      <DashboardHeader summary={data} />
      <OnboardingChecklist summary={data} />
      <StatCards summary={data} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3 [&>*]:min-w-0">
        <div className="min-w-0 xl:col-span-2">
          <ActivityCard summary={data} />
        </div>
        <MeetingsCard summary={data} />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3 [&>*]:min-w-0">
        <div className="min-w-0 xl:col-span-2">
          <MailTable summary={data} />
        </div>
        <MissedCard summary={data} />
      </div>
    </div>
  );
}
