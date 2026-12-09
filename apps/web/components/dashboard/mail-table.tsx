"use client";

import { Link } from "@tanstack/react-router";
import { Mail, Sort, SortDown, SortUp } from "iconoir-react";
import { useState } from "react";
import { Avatar, AvatarFallback } from "~/components/ui/avatar";
import { Card } from "~/components/ui/card";
import type { DashboardMail, DashboardSummary } from "~/lib/dashboard-types";
import { formatShortDateTime } from "~/lib/format";
import { EmptyState, PriorityPill } from "./dashboard-states";

type SortKey = "from" | "subject" | "priority" | "receivedAt";
const PRIORITY_RANK: Record<DashboardMail["priority"], number> = {
  urgent: 0,
  important: 1,
  normal: 2,
  low: 3,
};
const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "from", label: "From" },
  { key: "subject", label: "Subject" },
  { key: "priority", label: "Priority" },
  { key: "receivedAt", label: "Received" },
];

function sender(mail: DashboardMail) {
  return mail.fromName ?? mail.fromEmail;
}

function compare(a: DashboardMail, b: DashboardMail, key: SortKey): number {
  if (key === "priority") return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (key === "receivedAt") return a.receivedAt.localeCompare(b.receivedAt);
  if (key === "from") return sender(a).localeCompare(sender(b));
  return a.subject.localeCompare(b.subject);
}

/** "Incoming mail" table (reference B "Recent …" card): sortable, newest first. */
export function MailTable({ summary }: { summary: DashboardSummary }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({
    key: "receivedAt",
    dir: "desc",
  });
  const rows = [...summary.incoming].sort(
    (a, b) => compare(a, b, sort.key) * (sort.dir === "asc" ? 1 : -1),
  );

  return (
    <Card aria-labelledby="mail-title" role="region" className="gap-3 p-5 sm:p-6">
      <h2 id="mail-title" className="text-h3">
        Incoming mail
      </h2>
      {!summary.gmail.connected ? (
        <EmptyState
          Icon={Mail}
          title="Gmail isn't connected"
          help="Connect Gmail to see your newest mail here, sorted by priority."
          action={{ label: "Connect Gmail", to: "/integrations" }}
        />
      ) : rows.length === 0 ? (
        <EmptyState Icon={Mail} title="No new mail" help="Inbox zero. Nice." />
      ) : (
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left">
            <thead className="text-meta text-muted-foreground border-b">
              <tr>
                {COLUMNS.map(({ key, label }) => {
                  const active = sort.key === key;
                  const Icon = !active ? Sort : sort.dir === "asc" ? SortUp : SortDown;
                  return (
                    <th
                      key={key}
                      scope="col"
                      aria-sort={
                        active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"
                      }
                      className="px-2 py-2 font-medium"
                    >
                      <button
                        type="button"
                        className="hover:text-foreground focus-visible:ring-ring/50 inline-flex items-center gap-1 rounded-sm outline-none focus-visible:ring-[3px]"
                        onClick={() =>
                          setSort((s) => ({
                            key,
                            dir: s.key === key && s.dir === "desc" ? "asc" : "desc",
                          }))
                        }
                      >
                        {label}
                        <Icon aria-hidden className="size-3.5" />
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((mail) => (
                <tr key={mail.id} className="hover:bg-accent border-b last:border-0">
                  <td className="px-2 py-3">
                    <span className="flex items-center gap-2">
                      <Avatar className="size-7">
                        <AvatarFallback className="text-meta">
                          {sender(mail)[0]?.toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <span className="text-label truncate">{sender(mail)}</span>
                    </span>
                  </td>
                  <td className="text-label max-w-64 truncate px-2 py-3">
                    <Link
                      to="/inbox/$threadId"
                      params={{ threadId: mail.threadId }}
                      className="hover:underline focus-visible:ring-ring/50 rounded-sm outline-none focus-visible:ring-[3px]"
                    >
                      {mail.subject}
                    </Link>
                  </td>
                  <td className="px-2 py-3">
                    <PriorityPill priority={mail.priority} />
                  </td>
                  <td className="text-meta text-muted-foreground px-2 py-3 whitespace-nowrap">
                    <time dateTime={mail.receivedAt}>
                      {formatShortDateTime(mail.receivedAt, summary.timeZone)}
                    </time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
