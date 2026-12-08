"use client";

import { Link } from "@tanstack/react-router";
import { Calendar, Clock, Mail, Star, VideoCamera, WarningCircle } from "iconoir-react";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { useNow } from "~/hooks/use-now";
import type { DashboardMail, DashboardMeeting, DashboardSummary } from "~/lib/dashboard-types";
import { formatShortDateTime, formatTime } from "~/lib/format";

const JOIN_WINDOW_MS = 10 * 60_000;

/** DESIGN §2.4: urgent = solid orange pill, important = outlined brown pill; text + icon always. */
function PriorityPill({ priority }: { priority: DashboardMail["priority"] }) {
  if (priority === "urgent") {
    return (
      <span className="bg-primary text-primary-foreground text-meta inline-flex items-center gap-1 rounded-full px-2 py-0.5">
        <WarningCircle aria-hidden className="size-3.5" />
        Urgent
      </span>
    );
  }
  if (priority === "important") {
    return (
      <span className="border-secondary text-secondary-text text-meta inline-flex items-center gap-1 rounded-full border px-2 py-0.5">
        <Star aria-hidden className="size-3.5" />
        Important
      </span>
    );
  }
  return null;
}

function MailRow({ mail, timeZone }: { mail: DashboardMail; timeZone: string }) {
  return (
    <li>
      <Link
        to="/inbox/$threadId"
        params={{ threadId: mail.threadId }}
        className="hover:bg-accent focus-visible:ring-ring/50 flex flex-col gap-1 rounded-md p-2 outline-none focus-visible:ring-[3px]"
      >
        <span className="flex items-center justify-between gap-2">
          <span
            className={
              mail.priority === "low" ? "text-muted-foreground truncate" : "truncate font-semibold"
            }
          >
            {mail.fromName ?? mail.fromEmail}
          </span>
          <time className="text-meta text-muted-foreground shrink-0" dateTime={mail.receivedAt}>
            {formatShortDateTime(mail.receivedAt, timeZone)}
          </time>
        </span>
        <span className="flex items-center gap-2">
          <PriorityPill priority={mail.priority} />
          <span className="text-label truncate">{mail.subject}</span>
        </span>
      </Link>
    </li>
  );
}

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
    <li className="flex items-center justify-between gap-3 rounded-md p-2">
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-semibold">{meeting.title}</span>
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

/** DESIGN §6 empty state: icon, one-line title, one-line help, one button. */
function EmptyState({
  Icon,
  title,
  help,
  action,
}: {
  Icon: typeof Mail;
  title: string;
  help: string;
  action?: { label: string; to: "/integrations" };
}) {
  return (
    <Empty className="border-0 p-4">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon aria-hidden />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{help}</EmptyDescription>
      </EmptyHeader>
      {action ? (
        <EmptyContent>
          <Button asChild>
            <Link to={action.to}>{action.label}</Link>
          </Button>
        </EmptyContent>
      ) : null}
    </Empty>
  );
}

function Column({ title, children }: { title: string; children: React.ReactNode }) {
  const id = `col-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <Card aria-labelledby={id} role="region" className="gap-3 p-5">
      <h2 id={id} className="text-h3">
        {title}
      </h2>
      {children}
    </Card>
  );
}

/** Missed / Incoming mail / Upcoming meetings (DESIGN §5), stacked on small screens. */
export function SummaryColumns({ summary }: { summary: DashboardSummary }) {
  const now = useNow(30_000);
  const { gmail, calendar, missed, incoming, upcoming, timeZone } = summary;
  const missedCount = missed.mail.length + missed.meetings.length;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Column title="Missed since you were away">
        {!gmail.connected && !calendar.connected ? (
          <EmptyState
            Icon={Clock}
            title="Nothing to catch up on yet"
            help="Connect Gmail and Calendar and we'll show what came in while you were away."
            action={{ label: "Connect your apps", to: "/integrations" }}
          />
        ) : missedCount === 0 ? (
          <EmptyState
            Icon={Clock}
            title="You're all caught up"
            help="Nothing urgent arrived while you were away."
          />
        ) : (
          <ul className="flex flex-col gap-1">
            {missed.mail.map((mail) => (
              <MailRow key={mail.id} mail={mail} timeZone={timeZone} />
            ))}
            {missed.meetings.map((meeting) => (
              <MeetingRow key={meeting.id} meeting={meeting} timeZone={timeZone} now={now} />
            ))}
          </ul>
        )}
      </Column>

      <Column title="Incoming mail">
        {!gmail.connected ? (
          <EmptyState
            Icon={Mail}
            title="Gmail isn't connected"
            help="Connect Gmail to see your newest mail here, sorted by priority."
            action={{ label: "Connect Gmail", to: "/integrations" }}
          />
        ) : incoming.length === 0 ? (
          <EmptyState Icon={Mail} title="No new mail" help="Inbox zero. Nice." />
        ) : (
          <ul className="flex flex-col gap-1">
            {incoming.map((mail) => (
              <MailRow key={mail.id} mail={mail} timeZone={timeZone} />
            ))}
          </ul>
        )}
      </Column>

      <Column title="Upcoming meetings">
        {!calendar.connected ? (
          <EmptyState
            Icon={Calendar}
            title="Calendar isn't connected"
            help="Connect Google Calendar to see the next 24 hours here."
            action={{ label: "Connect Google Calendar", to: "/integrations" }}
          />
        ) : upcoming.length === 0 ? (
          <EmptyState
            Icon={Calendar}
            title="No meetings today"
            help="Nothing in the next 24 hours. Enjoy the focus time."
          />
        ) : (
          <ul className="flex flex-col gap-1">
            {upcoming.map((meeting) => (
              <MeetingRow key={meeting.id} meeting={meeting} timeZone={timeZone} now={now} />
            ))}
          </ul>
        )}
      </Column>
    </div>
  );
}
