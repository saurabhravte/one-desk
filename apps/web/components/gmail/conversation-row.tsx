"use client";

import { Link } from "@tanstack/react-router";
import { Archive, Attachment, Mail, MailOpen, Star, StarSolid, Trash } from "iconoir-react";
import type { KeyboardEvent, MouseEvent } from "react";
import { PriorityPill } from "~/components/dashboard/dashboard-states";
import { Button } from "~/components/ui/button";
import type { Conversation, MailAction, MailView } from "~/hooks/api/gmail";
import { formatMailTime } from "~/lib/format";
import { cn } from "~/lib/utils";
import type { InboxSearch } from "./views";

type Props = {
  conversation: Conversation;
  view: MailView;
  search: InboxSearch;
  selected: boolean;
  focused: boolean;
  now: Date;
  onAction: (action: MailAction) => void;
  onPrefetch: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLAnchorElement>) => void;
  onFocus: () => void;
};

/**
 * One conversation (DESIGN §5 Inbox rows): sender (bold when unread), count, subject,
 * snippet, time, priority pill (urgent/important), attachment icon. Hover or focus
 * shows Archive / Read / Star / Trash with 40 px targets.
 */
export function ConversationRow({
  conversation: c,
  view,
  search,
  selected,
  focused,
  now,
  onAction,
  onPrefetch,
  onKeyDown,
  onFocus,
}: Props) {
  const sender = c.fromName || c.fromEmail || "(no sender)";
  const act = (action: MailAction) => (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onAction(action);
  };
  const inTrash = view === "trash";
  return (
    <div
      className={cn(
        "group relative h-full border-b",
        selected ? "bg-accent" : "hover:bg-accent/60",
      )}
    >
      <Link
        to="/inbox/$threadId"
        params={{ threadId: c.threadId }}
        search={search}
        data-thread-id={c.threadId}
        tabIndex={focused ? 0 : -1}
        aria-current={selected ? "page" : undefined}
        onMouseEnter={onPrefetch}
        onFocus={() => {
          onPrefetch();
          onFocus();
        }}
        onKeyDown={onKeyDown}
        className="focus-visible:ring-ring flex h-full flex-col justify-center gap-0.5 px-4 py-2 outline-none focus-visible:ring-2 focus-visible:ring-inset"
      >
        <span className="flex items-center gap-2">
          {c.isUnread ? (
            <span aria-hidden className="bg-primary size-2 shrink-0 rounded-full" />
          ) : null}
          <span className={cn("min-w-0 flex-1 truncate", c.isUnread ? "font-semibold" : "")}>
            {sender}
            {c.messageCount > 1 ? (
              <span className="text-muted-foreground font-normal"> ({c.messageCount})</span>
            ) : null}
          </span>
          {c.isStarred ? (
            <StarSolid aria-label="Starred" className="text-primary-strong size-4 shrink-0" />
          ) : null}
          {c.hasAttachments ? (
            <Attachment
              aria-label="Has attachments"
              className="text-muted-foreground size-4 shrink-0"
            />
          ) : null}
          <time dateTime={c.receivedAt} className="text-meta text-muted-foreground shrink-0">
            {formatMailTime(c.receivedAt, now)}
          </time>
        </span>
        <span className="flex items-center gap-2">
          <span className={cn("min-w-0 flex-1 truncate", c.isUnread ? "font-medium" : "")}>
            {c.subject || "(no subject)"}
          </span>
          {c.priority === "urgent" || c.priority === "important" ? (
            <PriorityPill priority={c.priority} />
          ) : null}
        </span>
        <span className="text-small text-muted-foreground truncate">{c.snippet}</span>
        {c.isUnread ? <span className="sr-only">, unread</span> : null}
      </Link>

      <div
        className="bg-card absolute top-1/2 right-2 hidden -translate-y-1/2 items-center gap-0.5 rounded-lg border p-0.5 shadow-sm group-focus-within:flex group-hover:flex"
        role="group"
        aria-label={`Actions for ${c.subject || "conversation"}`}
      >
        {inTrash ? (
          <Button
            size="icon"
            variant="ghost"
            aria-label="Restore"
            onClick={act({ kind: "restore" })}
          >
            <Archive aria-hidden />
          </Button>
        ) : (
          <>
            <Button
              size="icon"
              variant="ghost"
              aria-label={view === "archive" ? "Move to inbox" : "Archive"}
              onClick={act(view === "archive" ? { kind: "unarchive" } : { kind: "archive" })}
            >
              <Archive aria-hidden />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={c.isUnread ? "Mark as read" : "Mark as unread"}
              onClick={act({ kind: "read", read: c.isUnread })}
            >
              {c.isUnread ? <MailOpen aria-hidden /> : <Mail aria-hidden />}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={c.isStarred ? "Remove star" : "Star"}
              onClick={act({ kind: "star", starred: !c.isStarred })}
            >
              {c.isStarred ? <StarSolid aria-hidden /> : <Star aria-hidden />}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Move to trash"
              onClick={act({ kind: "trash" })}
            >
              <Trash aria-hidden />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
