import { Calendar, Check, GoogleDocs, Mail, Sparks } from "iconoir-react";
import { BrandMark } from "~/components/app/brand-mark";
import {
  GitHubLogo,
  GmailLogo,
  GoogleCalendarLogo,
  GoogleDriveLogo,
  GoogleSheetsLogo,
} from "~/components/integrations/brand-logos";
import { cn } from "~/lib/utils";

/**
 * Product previews for the public pages (D112): small versions of the real screens,
 * drawn with the same tokens, so they follow the theme and never go stale. Every name
 * and number in them is made up. Decorative: the text next to each says what it shows.
 */
export function ProductFrame({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "bg-card text-card-foreground overflow-hidden rounded-2xl border shadow-[0_24px_60px_-30px_rgb(0_0_0/0.35)]",
        className,
      )}
    >
      <div className="bg-muted/60 flex items-center gap-2 border-b px-4 py-2.5">
        <span className="flex gap-1.5">
          <span className="bg-border size-2.5 rounded-full" />
          <span className="bg-border size-2.5 rounded-full" />
          <span className="bg-border size-2.5 rounded-full" />
        </span>
        <BrandMark className="ml-2 size-4" />
        <span className="text-meta text-muted-foreground">{title}</span>
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </div>
  );
}

const PRIORITY = {
  high: "bg-primary text-primary-foreground",
  normal: "bg-muted text-muted-foreground",
  low: "bg-muted/60 text-muted-foreground",
} as const;

export type DemoMail = {
  from: string;
  subject: string;
  priority: keyof typeof PRIORITY;
  time: string;
  unread?: boolean;
};

export const DEMO_INBOX: DemoMail[] = [
  {
    from: "Priya Shah",
    subject: "Contract needs your signature today",
    priority: "high",
    time: "9:12",
    unread: true,
  },
  {
    from: "Arjun Mehta",
    subject: "Can we move Thursday's review?",
    priority: "high",
    time: "8:40",
    unread: true,
  },
  { from: "Design weekly", subject: "Five layouts worth stealing", priority: "low", time: "8:02" },
  {
    from: "Neha Kapoor",
    subject: "Notes from the client call",
    priority: "normal",
    time: "Yesterday",
  },
  { from: "Billing", subject: "Your receipt for December", priority: "low", time: "Yesterday" },
];

export function InboxPreview({ mails = DEMO_INBOX }: { mails?: DemoMail[] }) {
  return (
    <ul className="divide-y rounded-xl border">
      {mails.map((m) => (
        <li key={m.subject}>
          <InboxRow mail={m} />
        </li>
      ))}
    </ul>
  );
}

export function InboxRow({ mail: m }: { mail: DemoMail }) {
  return (
    <span className="flex items-center gap-3 px-3 py-2.5">
      <span
        className={cn(
          "bg-muted text-meta grid size-8 shrink-0 place-items-center rounded-full",
          m.unread && "bg-primary/10 text-primary",
        )}
      >
        {m.from[0]}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("text-label block truncate", m.unread && "font-bold")}>{m.from}</span>
        <span className="text-meta text-muted-foreground block truncate">{m.subject}</span>
      </span>
      <span
        className={cn("text-meta hidden rounded-full px-2 py-0.5 sm:inline", PRIORITY[m.priority])}
      >
        {m.priority === "high" ? "Important" : m.priority === "normal" ? "Normal" : "Later"}
      </span>
      <span className="text-meta text-muted-foreground w-16 shrink-0 text-right">{m.time}</span>
    </span>
  );
}

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const BLOCKS = [
  { day: 0, start: 1, len: 2, title: "Team standup", tone: "bg-chart-2/20 border-chart-2" },
  { day: 1, start: 3, len: 3, title: "Client call", tone: "bg-brand/15 border-brand" },
  { day: 2, start: 0, len: 2, title: "Focus time", tone: "bg-chart-3/20 border-chart-3" },
  { day: 3, start: 2, len: 2, title: "Review with Arjun", tone: "bg-brand/15 border-brand" },
  { day: 4, start: 4, len: 2, title: "1:1 Neha", tone: "bg-chart-2/20 border-chart-2" },
];

export function CalendarPreview() {
  return (
    <div className="grid grid-cols-5 gap-2">
      {WEEK.map((d, i) => (
        <div key={d} className="flex flex-col gap-2">
          <span className="text-meta text-muted-foreground text-center">{d}</span>
          <div className="bg-muted/40 relative h-44 rounded-lg">
            {BLOCKS.filter((b) => b.day === i).map((b) => (
              <span
                key={b.title}
                className={cn(
                  "text-meta absolute inset-x-1 overflow-hidden rounded-md border-l-2 p-1.5",
                  b.tone,
                )}
                style={{ top: `${b.start * 16 + 4}%`, height: `${b.len * 15}%` }}
              >
                <span className="hidden sm:line-clamp-2">{b.title}</span>
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function AssistantPreview({
  ask = "Move my review with Arjun to Friday and let him know",
  cards = true,
}: {
  ask?: string;
  cards?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="bg-primary text-primary-foreground text-body ml-auto max-w-[85%] rounded-2xl rounded-br-md px-3.5 py-2">
        {ask}
      </p>
      {cards ? <PreviewCards /> : null}
    </div>
  );
}

export function PreviewCards() {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-meta text-muted-foreground flex items-center gap-1.5">
        <Sparks className="text-brand size-4" />
        {"Here’s what I’ll do. Nothing happens until you say so."}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <PreviewCard icon={<Calendar className="size-4" />} title="Move event">
          Review with Arjun · Thu 2:00 → <b>Fri 11:00</b>
        </PreviewCard>
        <PreviewCard icon={<Mail className="size-4" />} title="Send email">
          To Arjun: “Moved our review to Friday 11:00. See you then!”
        </PreviewCard>
      </div>
      <div className="flex gap-2">
        <span className="bg-primary text-primary-foreground text-button rounded-md px-3 py-1.5">
          Do both
        </span>
        <span className="text-button rounded-md border px-3 py-1.5">Edit</span>
      </div>
    </div>
  );
}

function PreviewCard({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-background rounded-xl border p-3">
      <p className="text-label mb-1 flex items-center gap-2">
        <span className="text-brand">{icon}</span>
        {title}
      </p>
      <p className="text-meta text-muted-foreground">{children}</p>
    </div>
  );
}

const APPS = [
  { name: "Gmail", Icon: GmailLogo, on: true },
  { name: "Calendar", Icon: GoogleCalendarLogo, on: true },
  { name: "Drive", Icon: GoogleDriveLogo, on: true },
  // SVGL has no Google Docs logo, so Docs keeps the icon set's drawing.
  { name: "Docs", Icon: GoogleDocs, on: false },
  { name: "Sheets", Icon: GoogleSheetsLogo, on: true },
  { name: "GitHub", Icon: GitHubLogo, on: false },
];

export function AppsPreview() {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {APPS.map(({ name, Icon, on }) => (
        <div key={name} className="flex items-center gap-2.5 rounded-xl border p-3">
          <span className="bg-muted grid size-8 place-items-center rounded-lg">
            <Icon className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="text-label block">{name}</span>
            <span
              className={cn(
                "text-meta flex items-center gap-1",
                on ? "text-success" : "text-muted-foreground",
              )}
            >
              {on ? <Check className="size-3" /> : null}
              {on ? "Connected" : "Connect"}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}
