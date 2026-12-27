"use client";

import { Link } from "@tanstack/react-router";
import { Calendar, Clock, VideoCamera } from "iconoir-react";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { useNow } from "~/hooks/use-now";
import type { DashboardMail, DashboardMeeting, DashboardSummary } from "~/lib/dashboard-types";
import { formatShortDateTime, formatTime } from "~/lib/format";
import { EmptyState, PriorityPill } from "./dashboard-states";

const JOIN_WINDOW_MS = 10 * 60_000;

function MeetingRow({
  meeting,
  timeZone,
  now,
}: {
  meeting: DashboardMeeting;
  timeZone: string;
  now: Date;
}) {
  const start = new Date(meeting.startAt).getTime();
  const end = new Date(meeting.endAt).getTime();
  const joinable =
    meeting.meetUrl && start - now.getTime() <= JOIN_WINDOW_MS && end > now.getTime();
  return (
    <li className="flex items-center justify-between gap-3 rounded-lg p-2">
      <span className="flex min-w-0 flex-col">
        <span className="text-label truncate">{meeting.title.trim() || "(No title)"}</span>
        <span className="text-meta text-muted-foreground">
          <time dateTime={meeting.startAt}>{formatTime(meeting.startAt, timeZone)}</time> –{" "}
          <time dateTime={meeting.endAt}>{formatTime(meeting.endAt, timeZone)}</time>
        </span>
      </span>
      {joinable && meeting.meetUrl ? (
        <Button asChild size="sm">
          <a href={meeting.meetUrl} target="_blank" rel="noopener noreferrer">
            <VideoCamera aria-hidden />
            Join
          </a>
        </Button>
      ) : null}
    </li>
  );
}

function MissedMailRow({ mail, timeZone }: { mail: DashboardMail; timeZone: string }) {
  return (
    <li>
      <Link
        to="/inbox/$threadId"
        params={{ threadId: mail.threadId }}
        className="hover:bg-accent focus-visible:ring-ring/50 flex flex-col gap-1 rounded-lg p-2 outline-none focus-visible:ring-[3px]"
      >
        <span className="flex items-center justify-between gap-2">
          <span className="text-label truncate">{mail.fromName ?? mail.fromEmail}</span>
          <PriorityPill priority={mail.priority} />
        </span>
        <span className="text-meta text-muted-foreground truncate">
          {mail.subject} · {formatShortDateTime(mail.receivedAt, timeZone)}
        </span>
      </Link>
    </li>
  );
}

function SideCard({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Card aria-labelledby={id} role="region" className="gap-3 p-5 sm:p-6">
      <h2 id={id} className="text-h3">
        {title}
      </h2>
      {children}
    </Card>
  );
}

/** Next 24 hours; "Join" from 10 minutes before a meeting with a Meet link (DESIGN §5). */
export function MeetingsCard({ summary }: { summary: DashboardSummary }) {
  const now = useNow(30_000);
  return (
    <SideCard id="meetings-title" title="Upcoming meetings">
      {!summary.calendar.connected ? (
        <EmptyState
          Icon={Calendar}
          title="Calendar isn't connected"
          help="Connect Google Calendar to see the next 24 hours here."
          action={{ label: "Connect Google Calendar", to: "/integrations" }}
        />
      ) : summary.upcoming.length === 0 ? (
        <EmptyState
          Icon={Calendar}
          title="No meetings today"
          help="Nothing in the next 24 hours. Enjoy the focus time."
        />
      ) : (
        <ul className="flex flex-col gap-1">
          {summary.upcoming.map((m) => (
            <MeetingRow key={m.id} meeting={m} timeZone={summary.timeZone} now={now} />
          ))}
        </ul>
      )}
    </SideCard>
  );
}

/** Urgent and important mail and meetings since the person was last here. */
export function MissedCard({ summary }: { summary: DashboardSummary }) {
  const now = useNow(30_000);
  const { gmail, calendar, missed, timeZone } = summary;
  const count = missed.mail.length + missed.meetings.length;
  return (
    <SideCard id="missed-title" title="Missed since you were away">
      {!gmail.connected && !calendar.connected ? (
        <EmptyState
          Icon={Clock}
          title="Nothing to catch up on yet"
          help="Connect Gmail and Calendar and we'll show what came in while you were away."
          action={{ label: "Connect your apps", to: "/integrations" }}
        />
      ) : count === 0 ? (
        <EmptyState
          Icon={Clock}
          title="You're all caught up"
          help="Nothing urgent arrived while you were away."
        />
      ) : (
        <ul className="flex flex-col gap-1">
          {missed.mail.map((m) => (
            <MissedMailRow key={m.id} mail={m} timeZone={timeZone} />
          ))}
          {missed.meetings.map((m) => (
            <MeetingRow key={m.id} meeting={m} timeZone={timeZone} now={now} />
          ))}
        </ul>
      )}
    </SideCard>
  );
}
