import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Calendar, Clock, Mail, Sparks } from "iconoir-react";
import { DotSparkline } from "~/components/charts/dot-sparkline";
import { Card } from "~/components/ui/card";
import { lastTwoWeeks } from "~/lib/activity";
import type { DashboardSummary } from "~/lib/dashboard-types";
import { formatShortDateTime } from "~/lib/format";
import { cn } from "~/lib/utils";
import { ChangeLine } from "./change-line";

type Tone = "primary" | "highlight";

function StatCard({
  title,
  Icon,
  tone,
  value,
  footer,
  spark,
  to,
  linkLabel,
}: {
  title: string;
  Icon: typeof Mail;
  tone: Tone;
  /** null = the source isn't connected: a dash, said in words for screen readers. */
  value: number | null;
  footer: React.ReactNode;
  spark: number[] | null;
  to: "/inbox" | "/calendar" | "/history" | "/integrations";
  linkLabel: string;
}) {
  return (
    <Card className="relative gap-4 p-5">
      <div className="flex items-center gap-2 pr-8">
        <span
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-lg",
            tone === "primary"
              ? "bg-chip-primary text-primary-strong"
              : "bg-chip-highlight text-highlight",
          )}
        >
          <Icon aria-hidden />
        </span>
        <h2 className="text-label">{title}</h2>
      </div>
      <Link
        to={to}
        aria-label={linkLabel}
        title={linkLabel}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 absolute top-4 right-4 rounded-md p-1 outline-none focus-visible:ring-[3px]"
      >
        <ArrowUpRight aria-hidden />
      </Link>
      <div className="flex items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-[2rem] leading-none font-extrabold tracking-tight tabular-nums">
            {value === null ? (
              <>
                <span aria-hidden>—</span>
                <span className="sr-only">Not available</span>
              </>
            ) : (
              value.toLocaleString()
            )}
          </p>
          {footer}
        </div>
        <DotSparkline values={spark} tone={tone} />
      </div>
    </Card>
  );
}

const Muted = ({ children }: { children: React.ReactNode }) => (
  <p className="text-meta text-muted-foreground">{children}</p>
);

/** KPI row (DESIGN §5.1 B): unread, meetings today, missed while away, AI actions. */
export function StatCards({ summary }: { summary: DashboardSummary }) {
  const { stats, gmail, calendar, activity, localDate, lastSeenAt, timeZone } = summary;
  const anySource = gmail.connected || calendar.connected;
  // Connected but not synced yet: counts arrive with the Inbox (Phase 3) and Calendar (Phase 4).
  const mailReady = gmail.connected && stats.unread !== null;
  const calendarReady = calendar.connected && stats.meetingsToday !== null;
  const anyReady = mailReady || calendarReady;
  const ai = lastTwoWeeks(activity.days, localDate, (d) => d.assistant);

  return (
    <section
      aria-label="At a glance"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      <StatCard
        title="Unread mail"
        Icon={Mail}
        tone="primary"
        value={mailReady ? stats.unread : null}
        footer={
          <Muted>
            {mailReady
              ? `${stats.urgent ?? 0} urgent`
              : gmail.connected
                ? "Shows up once your mail syncs"
                : "Connect Gmail to see it"}
          </Muted>
        }
        spark={null}
        to={gmail.connected ? "/inbox" : "/integrations"}
        linkLabel={gmail.connected ? "Open inbox" : "Connect Gmail"}
      />
      <StatCard
        title="Meetings today"
        Icon={Calendar}
        tone="highlight"
        value={calendarReady ? stats.meetingsToday : null}
        footer={
          <Muted>
            {calendarReady
              ? "In your calendar"
              : calendar.connected
                ? "Shows up once your calendar syncs"
                : "Connect Calendar to see them"}
          </Muted>
        }
        spark={null}
        to={calendar.connected ? "/calendar" : "/integrations"}
        linkLabel={calendar.connected ? "Open calendar" : "Connect Google Calendar"}
      />
      <StatCard
        title="Missed while away"
        Icon={Clock}
        tone="primary"
        value={anyReady ? stats.missedSinceAway : null}
        footer={
          <Muted>
            {!anySource
              ? "Connect an app to track this"
              : !anyReady
                ? "Shows up once your apps sync"
                : lastSeenAt
                  ? `Since ${formatShortDateTime(lastSeenAt, timeZone)}`
                  : "Since your first visit"}
          </Muted>
        }
        spark={null}
        to={anySource ? "/inbox" : "/integrations"}
        linkLabel={anySource ? "See what you missed" : "Connect an app"}
      />
      <StatCard
        title="AI actions this week"
        Icon={Sparks}
        tone="highlight"
        value={stats.aiActionsThisWeek}
        footer={<ChangeLine current={ai.thisWeek} previous={ai.lastWeek} />}
        spark={ai.series}
        to="/history"
        linkLabel="Open history"
      />
    </section>
  );
}
