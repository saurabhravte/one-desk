import type { DashboardSummary } from "~/lib/dashboard-types";

export type ActivityDay = DashboardSummary["activity"]["days"][number];
export type ActivityView = "week" | "month";

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * The days the chart shows: this week (from weekStartsOn) or this calendar month.
 * Always the whole range, with zeros for days the summary didn't include.
 */
export function daysForView(
  activity: DashboardSummary["activity"],
  today: string,
  view: ActivityView,
): ActivityDay[] {
  let start: string;
  let end: string;
  if (view === "month") {
    start = `${today.slice(0, 7)}-01`;
    const next = new Date(`${start}T00:00:00Z`);
    next.setUTCMonth(next.getUTCMonth() + 1, 0);
    end = next.toISOString().slice(0, 10);
  } else {
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    start = addDays(today, -((weekday - activity.weekStartsOn + 7) % 7));
    end = addDays(start, 6);
  }
  const byDate = new Map(activity.days.map((d) => [d.date, d]));
  const out: ActivityDay[] = [];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    out.push(byDate.get(date) ?? { date, you: 0, assistant: 0 });
  }
  return out;
}

/** Totals for the 7 days ending today and the 7 days before, for "vs last week". */
export function lastTwoWeeks(days: ActivityDay[], today: string, pick: (d: ActivityDay) => number) {
  const sum = (from: string, to: string) =>
    days.filter((d) => d.date >= from && d.date <= to).reduce((n, d) => n + pick(d), 0);
  const thisWeek = sum(addDays(today, -6), today);
  const lastWeek = sum(addDays(today, -13), addDays(today, -7));
  const series = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i - 6);
    const day = days.find((d) => d.date === date);
    return day ? pick(day) : 0;
  });
  return { thisWeek, lastWeek, series };
}

/** "+40%", "−25%", "New" (nothing last week), "No change" — never colour alone. */
export function changeLabel(
  current: number,
  previous: number,
): {
  text: string;
  direction: "up" | "down" | "flat";
} {
  if (current === previous) return { text: "No change", direction: "flat" };
  if (previous === 0) return { text: "New this week", direction: "up" };
  const pct = Math.round(((current - previous) / previous) * 100);
  return pct > 0
    ? { text: `+${pct}%`, direction: "up" }
    : { text: `−${Math.abs(pct)}%`, direction: "down" };
}
