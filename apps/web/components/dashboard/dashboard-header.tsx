"use client";

import { useNow } from "~/hooks/use-now";
import type { DashboardSummary } from "~/lib/dashboard-types";
import { formatAgo, formatLongDateTime } from "~/lib/format";

/** UI copy, not data (ARCHITECTURE §14a): the period itself comes from the API. */
const GREETINGS: Record<DashboardSummary["greeting"]["period"], string> = {
  morning: "Good morning",
  afternoon: "Good afternoon",
  evening: "Good evening",
  night: "Working late",
};

export function greetingText({ period, firstName }: DashboardSummary["greeting"]): string {
  const name = firstName?.trim();
  const base = GREETINGS[period];
  const text = name ? `${base}, ${name}` : base;
  return period === "night" ? `${text}?` : text;
}

/** Page heading (reference B): greeting, freshness and local time, today's quote. */
export function DashboardHeader({ summary }: { summary: DashboardSummary }) {
  const now = useNow(15_000);
  return (
    <header className="flex flex-col gap-1">
      <title>Home · OneDesk</title>
      <h1 className="text-h1 sm:text-[2.25rem] sm:leading-[2.75rem]">
        {greetingText(summary.greeting)}
      </h1>
      <p className="text-label text-muted-foreground">
        Last updated {formatAgo(summary.updatedAt, now)}
        <span aria-hidden> · </span>
        <time dateTime={now.toISOString()}>{formatLongDateTime(now, summary.timeZone)}</time>
      </p>
      {summary.quote ? (
        <figure className="text-label mt-2 flex flex-wrap gap-x-2">
          <blockquote className="text-secondary-text italic">“{summary.quote.text}”</blockquote>
          <figcaption className="text-muted-foreground">— {summary.quote.author}</figcaption>
        </figure>
      ) : null}
    </header>
  );
}
