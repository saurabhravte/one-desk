"use client";

import { useState } from "react";
import { DotMatrixChart } from "~/components/charts/dot-matrix-chart";
import { Card } from "~/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { daysForView, lastTwoWeeks, type ActivityView } from "~/lib/activity";
import type { DashboardSummary } from "~/lib/dashboard-types";
import { ChangeLine } from "./change-line";

function dayLabel(date: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * The large chart card (reference B): your and the assistant's actions per day this
 * week or month, from history. Future days are faded, after a "Today" divider.
 */
export function ActivityCard({ summary }: { summary: DashboardSummary }) {
  const [view, setView] = useState<ActivityView>("week");
  const { activity, localDate } = summary;
  const total = lastTwoWeeks(activity.days, localDate, (d) => d.you + d.assistant);
  const assistantShare =
    total.thisWeek > 0
      ? Math.round(
          (lastTwoWeeks(activity.days, localDate, (d) => d.assistant).thisWeek / total.thisWeek) *
            100,
        )
      : null;
  const days = daysForView(activity, localDate, view);
  const empty = days.every((d) => d.you + d.assistant === 0);

  return (
    <Card aria-labelledby="activity-title" role="region" className="gap-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="activity-title" className="text-h3">
            Your activity
          </h2>
          <p className="flex items-baseline gap-3">
            <span className="text-[2.25rem] leading-none font-extrabold tracking-tight tabular-nums">
              {total.thisWeek.toLocaleString()}
            </span>
            <span className="text-meta text-muted-foreground">actions in the last 7 days</span>
          </p>
          <ChangeLine current={total.thisWeek} previous={total.lastWeek} />
        </div>
        <div className="flex flex-col items-end gap-3">
          <div className="flex items-center gap-2">
            {assistantShare !== null ? (
              <span className="bg-chip-primary text-primary-strong text-meta rounded-full px-2.5 py-1">
                Assistant did {assistantShare}%
              </span>
            ) : null}
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              aria-label="Range"
              value={view}
              onValueChange={(v) => {
                if (v) setView(v as ActivityView);
              }}
            >
              <ToggleGroupItem value="week" className="px-3">
                Week
              </ToggleGroupItem>
              <ToggleGroupItem value="month" className="px-3">
                Month
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
          <ul className="text-meta text-muted-foreground flex gap-4" aria-label="Legend">
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="bg-chart-1 size-2 rounded-full" /> You
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="bg-chart-2 size-2 rounded-full" /> Assistant
            </li>
          </ul>
        </div>
      </div>
      <div className="relative">
        <DotMatrixChart
          days={days}
          today={localDate}
          formatDay={dayLabel}
          label={`Actions per day this ${view}: you in orange, the assistant in violet.`}
        />
        {empty ? (
          <p className="text-label bg-card/90 absolute inset-x-0 top-16 mx-auto w-fit max-w-sm rounded-lg border px-4 py-2 text-center shadow-xs">
            Nothing yet this {view}. Emails you send and what the assistant does show up here.
          </p>
        ) : null}
      </div>
    </Card>
  );
}
