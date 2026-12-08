"use client";

import type { DashboardSummary } from "~/lib/dashboard-types";
import { useNow } from "~/hooks/use-now";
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

/**
 * The framed greeting (DESIGN §5, signature 1.5 px orange outline): greeting, the
 * date and time where the person is, today's quote, and how fresh this page is.
 */
export function GreetingCard({ summary }: { summary: DashboardSummary }) {
  const now = useNow(15_000);
  return (
    <section
      aria-labelledby="greeting"
      className="border-brand bg-card flex flex-col gap-3 rounded-xl border-[1.5px] p-6 sm:p-8"
    >
      <title>Your desk · OneDesk</title>
      <h1 id="greeting" className="text-h1 sm:text-display">
        {greetingText(summary.greeting)}
      </h1>
      <p className="text-label text-muted-foreground">
        <time dateTime={now.toISOString()}>{formatLongDateTime(now, summary.timeZone)}</time>
        <span aria-hidden> · </span>
        <span>Last updated {formatAgo(summary.updatedAt, now)}</span>
      </p>
      {summary.quote ? (
        <figure className="mt-2 flex flex-col gap-1">
          <blockquote className="text-lead italic">“{summary.quote.text}”</blockquote>
          <figcaption className="text-label text-secondary-text">
            — {summary.quote.author}
          </figcaption>
        </figure>
      ) : null}
    </section>
  );
}
