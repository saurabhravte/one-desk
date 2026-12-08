import type { DashboardSummary } from "~/lib/dashboard-types";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Calendar, Clock, Mail, Sparks } from "iconoir-react";
import { Card } from "~/components/ui/card";

type Stat = {
  title: string;
  /** null = the source isn't connected: show a dash and how to connect it. */
  value: number | null;
  detail: string;
  to: "/inbox" | "/calendar" | "/history" | "/integrations";
  linkLabel: string;
  Icon: typeof Mail;
};

function statsFor(summary: DashboardSummary): Stat[] {
  const { stats, gmail, calendar } = summary;
  const anySource = gmail.connected || calendar.connected;
  return [
    {
      title: "Unread mail",
      value: gmail.connected ? stats.unread : null,
      detail: gmail.connected ? `${stats.urgent ?? 0} urgent` : "Connect Gmail to see it",
      to: gmail.connected ? "/inbox" : "/integrations",
      linkLabel: gmail.connected ? "Open inbox" : "Connect Gmail",
      Icon: Mail,
    },
    {
      title: "Meetings today",
      value: calendar.connected ? stats.meetingsToday : null,
      detail: calendar.connected ? "In your calendar" : "Connect Google Calendar to see them",
      to: calendar.connected ? "/calendar" : "/integrations",
      linkLabel: calendar.connected ? "Open calendar" : "Connect Google Calendar",
      Icon: Calendar,
    },
    {
      title: "Missed while away",
      value: anySource ? stats.missedSinceAway : null,
      detail: anySource ? "Urgent mail and meetings" : "Connect an app to track this",
      to: anySource ? "/inbox" : "/integrations",
      linkLabel: anySource ? "See what you missed" : "Connect an app",
      Icon: Clock,
    },
    {
      title: "AI actions this week",
      value: stats.aiActionsThisWeek,
      detail: "Done by your assistant",
      to: "/history",
      linkLabel: "Open history",
      Icon: Sparks,
    },
  ];
}

/** KPI row (DESIGN §5.1 B): icon chip, title, big number, a line of context, a link. */
export function StatCards({ summary }: { summary: DashboardSummary }) {
  return (
    <section
      aria-label="At a glance"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {statsFor(summary).map(({ title, value, detail, to, linkLabel, Icon }) => (
        <Card key={title} className="relative gap-3 p-5">
          <div className="flex items-center gap-2">
            <span className="bg-accent text-ring flex size-8 items-center justify-center rounded-md">
              <Icon aria-hidden />
            </span>
            <h2 className="text-label">{title}</h2>
          </div>
          <p className="text-h1 font-extrabold tabular-nums">
            {value === null ? (
              <>
                <span aria-hidden>—</span>
                <span className="sr-only">Not available</span>
              </>
            ) : (
              value
            )}
          </p>
          <p className="text-meta text-muted-foreground">{detail}</p>
          <Link
            to={to}
            aria-label={linkLabel}
            title={linkLabel}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 absolute top-4 right-4 rounded-md p-1 outline-none focus-visible:ring-[3px]"
          >
            <ArrowUpRight aria-hidden />
          </Link>
        </Card>
      ))}
    </section>
  );
}
