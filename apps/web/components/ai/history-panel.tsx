"use client";

import { Link } from "@tanstack/react-router";
import { ChatBubble, ClockRotateRight } from "iconoir-react";
import { Skeleton } from "~/components/ui/skeleton";
import { useRecentActions, useSessions } from "~/hooks/api/ai";
import { formatAgo } from "~/lib/format";
import { cn } from "~/lib/utils";

/**
 * The chat's History panel (T5.8, DESIGN §5): recent conversations to reopen, what the
 * assistant did lately, and a way to the full History page.
 */
export function HistoryPanel({
  current,
  onOpen,
}: {
  current: string | null;
  /** Called after choosing a conversation (closes the sheet on phones). */
  onOpen?: () => void;
}) {
  const sessions = useSessions();
  const actions = useRecentActions();
  const now = new Date();

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="recent-sessions" className="flex flex-col gap-2">
        <h2 id="recent-sessions" className="text-label text-muted-foreground">
          Recent conversations
        </h2>
        {sessions.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : sessions.isError ? (
          <p className="text-small text-muted-foreground">These didn&apos;t load.</p>
        ) : sessions.data.items.length === 0 ? (
          <p className="text-small text-muted-foreground">Nothing yet.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {sessions.data.items.map((s) => (
              <li key={s.id}>
                <Link
                  to="/ai"
                  search={{ session: s.id }}
                  onClick={onOpen}
                  aria-current={s.id === current ? "page" : undefined}
                  className={cn(
                    "hover:bg-accent flex flex-col gap-0.5 rounded-lg px-2 py-1.5",
                    s.id === current && "bg-accent",
                  )}
                >
                  <span className="text-small flex items-center gap-2">
                    <ChatBubble aria-hidden className="text-muted-foreground size-4 shrink-0" />
                    <span className="truncate">{s.title}</span>
                  </span>
                  <span className="text-meta text-muted-foreground pl-6">
                    {formatAgo(s.updatedAt, now)}
                    {s.pending ? ` · ${s.pending} waiting for you` : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="recent-actions" className="flex flex-col gap-2">
        <h2 id="recent-actions" className="text-label text-muted-foreground">
          What the assistant did
        </h2>
        {actions.isPending ? (
          <Skeleton className="h-16 w-full" />
        ) : actions.isError ? (
          <p className="text-small text-muted-foreground">This didn&apos;t load.</p>
        ) : actions.data.items.length === 0 ? (
          <p className="text-small text-muted-foreground">Nothing yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {actions.data.items.map((a) => (
              <li key={a.id} className="text-small">
                <p>{a.summary}</p>
                <p className="text-meta text-muted-foreground">{formatAgo(a.createdAt, now)}</p>
              </li>
            ))}
          </ul>
        )}
        <Link to="/history" className="text-small flex items-center gap-2 underline">
          <ClockRotateRight aria-hidden /> View full history
        </Link>
      </section>
    </div>
  );
}
