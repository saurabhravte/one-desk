"use client";

import { Link } from "@tanstack/react-router";
import {
  Archive,
  ArrowLeft,
  Attachment,
  ForwardMessage,
  Mail,
  Star,
  StarSolid,
  Trash,
  Undo,
  WarningTriangle,
} from "iconoir-react";
import { useEffect, useRef, useState } from "react";
import { InlineCompose, type ReplyMode } from "~/components/compose/inline-compose";
import { PriorityPill } from "~/components/dashboard/dashboard-states";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { useMailAction, useThread, type MailThread } from "~/hooks/api/gmail";
import { errorMessage } from "~/lib/error-message";
import { formatBytes, formatLongDateTime } from "~/lib/format";
import { cn } from "~/lib/utils";
import { LabelMenu } from "./label-menu";
import { PriorityMenu } from "./priority-menu";
import type { InboxSearch } from "./views";

type Message = MailThread["messages"][number];

/**
 * A conversation (T3.5, DESIGN §5 Thread): messages stacked oldest → newest with the
 * newest open, a sticky action bar, plain-text bodies only (never HTML). Opening an
 * unread conversation marks it read (no history entry).
 */
export function ThreadView({ threadId, search }: { threadId: string; search: InboxSearch }) {
  const thread = useThread(threadId);
  const act = useMailAction();
  const markedRead = useRef<string | null>(null);
  const [replying, setReplying] = useState<{ mode: ReplyMode; messageId: string } | null>(null);

  useEffect(() => {
    if (thread.data?.isUnread && markedRead.current !== threadId) {
      markedRead.current = threadId;
      act({ kind: "read", read: true, auto: true }, [threadId], { quiet: true });
    }
  }, [thread.data?.isUnread, threadId, act]);

  if (thread.isPending) {
    return (
      <div aria-busy="true" aria-label="Loading conversation" className="flex flex-col gap-4 p-6">
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );
  }
  if (thread.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 p-6">
        <h1 className="text-h2">This conversation didn&apos;t load</h1>
        <p className="text-muted-foreground">
          {errorMessage(thread.error, "Check your connection and try again.")}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void thread.refetch()}>
            Try again
          </Button>
          <Button asChild variant="ghost">
            <Link to="/inbox" search={search}>
              Back to the list
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  const t = thread.data;
  const run = (action: Parameters<typeof act>[0]) => act(action, [threadId]);
  const newest = t.messages[t.messages.length - 1];
  // Reply all only makes sense when the newest message went to more than one person.
  const manyPeople = newest ? newest.to.length + newest.cc.length > 1 : false;
  const startReply = (mode: ReplyMode) => newest && setReplying({ mode, messageId: newest.id });
  return (
    <article aria-labelledby="thread-subject" className="flex min-h-full flex-col">
      <div
        role="toolbar"
        aria-label="Conversation actions"
        className="bg-background/95 sticky top-0 z-10 flex items-center gap-1 border-b px-3 py-2 backdrop-blur"
      >
        <Button asChild variant="ghost" size="icon" className="lg:hidden">
          <Link to="/inbox" search={search} aria-label="Back to the list">
            <ArrowLeft aria-hidden />
          </Link>
        </Button>
        <Button variant="ghost" size="icon" aria-label="Reply" onClick={() => startReply("reply")}>
          <Undo aria-hidden />
        </Button>
        {t.isTrashed ? (
          <Button variant="ghost" onClick={() => run({ kind: "restore" })}>
            <Archive aria-hidden /> Restore
          </Button>
        ) : (
          <>
            <Button
              variant="ghost"
              onClick={() => run(t.isArchived ? { kind: "unarchive" } : { kind: "archive" })}
            >
              <Archive aria-hidden /> {t.isArchived ? "Move to inbox" : "Archive"}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Mark as unread"
              onClick={() => run({ kind: "read", read: false })}
            >
              <Mail aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t.isStarred ? "Remove star" : "Star"}
              aria-pressed={t.isStarred}
              onClick={() => run({ kind: "star", starred: !t.isStarred })}
            >
              {t.isStarred ? (
                <StarSolid aria-hidden className="text-primary-strong" />
              ) : (
                <Star aria-hidden />
              )}
            </Button>
            <LabelMenu
              labelIds={t.labelIds}
              onToggle={(labelId, on) => run({ kind: "label", labelId, on })}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Move to trash"
              onClick={() => run({ kind: "trash" })}
            >
              <Trash aria-hidden />
            </Button>
          </>
        )}
      </div>

      <header className="flex flex-col gap-2 px-6 pt-5 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1 id="thread-subject" className="text-h1 min-w-0 break-words">
            {t.subject || "(no subject)"}
          </h1>
          {t.priority === "urgent" || t.priority === "important" ? (
            <PriorityPill priority={t.priority} />
          ) : null}
          <PriorityMenu threadId={t.threadId} priority={t.priority} />
        </div>
        {t.offline ? (
          <p role="status" className="text-small text-muted-foreground flex items-center gap-2">
            <WarningTriangle aria-hidden className="size-4" />
            Gmail couldn&apos;t be reached, so this is the copy OneDesk saved.
          </p>
        ) : null}
      </header>

      <ol className="flex flex-col gap-3 px-6">
        {t.messages.map((m, i) => (
          <MessageCard key={m.id} message={m} startOpen={i === t.messages.length - 1} />
        ))}
      </ol>

      <div className="flex flex-col gap-3 px-6 pt-4 pb-10">
        {replying ? (
          <InlineCompose
            key={`${replying.mode}-${replying.messageId}`}
            mode={replying.mode}
            messageId={replying.messageId}
            onClose={() => setReplying(null)}
          />
        ) : newest ? (
          <div role="group" aria-label="Answer" className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => startReply("reply")}>
              <Undo aria-hidden /> Reply
            </Button>
            {manyPeople ? (
              <Button variant="outline" onClick={() => startReply("replyAll")}>
                <Undo aria-hidden /> Reply all
              </Button>
            ) : null}
            <Button variant="outline" onClick={() => startReply("forward")}>
              <ForwardMessage aria-hidden /> Forward
            </Button>
          </div>
        ) : null}
      </div>
    </article>
  );
}

function MessageCard({ message: m, startOpen }: { message: Message; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const sender = m.fromName || m.fromEmail;
  const when = formatLongDateTime(
    new Date(m.receivedAt),
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const recipients = (list: Message["to"]) => list.map((a) => a.name || a.email).join(", ");
  return (
    <li className="bg-card rounded-xl border">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-start gap-3 rounded-xl p-4 text-left"
      >
        <span
          aria-hidden
          className="bg-chip-primary text-primary-strong flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
        >
          {(sender.trim()[0] ?? "?").toUpperCase()}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-label truncate">
              {m.fromName ? (
                <>
                  {m.fromName}{" "}
                  <span className="text-muted-foreground font-normal">&lt;{m.fromEmail}&gt;</span>
                </>
              ) : (
                m.fromEmail
              )}
            </span>
            <time dateTime={m.receivedAt} className="text-meta text-muted-foreground">
              {when}
            </time>
          </span>
          {open ? (
            <span className="text-meta text-muted-foreground">
              To {recipients(m.to) || "(no recipients)"}
              {m.cc.length ? ` · Cc ${recipients(m.cc)}` : ""}
            </span>
          ) : (
            <span className="text-small text-muted-foreground truncate">
              {m.bodyText.slice(0, 160)}
            </span>
          )}
        </span>
      </button>
      {open ? (
        <div className="flex flex-col gap-4 px-4 pb-4 pl-16">
          <div className={cn("text-body break-words whitespace-pre-wrap")}>
            {m.bodyText || "(no text)"}
          </div>
          {m.attachments.length ? (
            <ul aria-label="Attachments" className="flex flex-wrap gap-2">
              {m.attachments.map((a) => (
                <li
                  key={a.partId}
                  className="text-small flex items-center gap-2 rounded-lg border px-3 py-2"
                >
                  <Attachment aria-hidden className="text-muted-foreground size-4" />
                  <span className="max-w-48 truncate">{a.filename}</span>
                  <span className="text-muted-foreground">{formatBytes(a.size)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
