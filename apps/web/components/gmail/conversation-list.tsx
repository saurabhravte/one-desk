"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import { CloudSync, Mail, MailOpen, Star, Trash, WarningCircle } from "iconoir-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { EmptyState } from "~/components/dashboard/dashboard-states";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { Spinner } from "~/components/ui/spinner";
import {
  useConversations,
  useMailAction,
  usePrefetchThread,
  type Conversation,
  type MailAction,
  type MailView,
} from "~/hooks/api/gmail";
import { useNow } from "~/hooks/use-now";
import { ConversationRow } from "./conversation-row";

export const ROW_HEIGHT = 88;

const EMPTY: Record<MailView, { title: string; help: string }> = {
  inbox: { title: "You're all caught up", help: "New mail shows up here as it arrives." },
  unread: { title: "Nothing unread", help: "Everything in your inbox has been read." },
  starred: { title: "No starred conversations", help: "Star a conversation to keep it handy." },
  urgent: {
    title: "Nothing marked urgent",
    help: "Priority sorting arrives with the assistant. Until then, every message counts as Normal.",
  },
  important: {
    title: "Nothing marked important",
    help: "Priority sorting arrives with the assistant. Until then, every message counts as Normal.",
  },
  sent: { title: "No sent mail here yet", help: "Mail you send from Gmail shows up here." },
  archive: {
    title: "Nothing archived",
    help: "Archived conversations leave the inbox and wait here.",
  },
  trash: { title: "Trash is empty", help: "Gmail deletes trashed mail for good after 30 days." },
};

type Props = { view: MailView; label?: string; selectedThreadId?: string };

/**
 * The virtualised conversation list (T3.4): only visible rows are in the page, so
 * thousands scroll smoothly. Keyboard: ↑/↓ or j/k move, Enter opens, e archives,
 * # trashes, s stars, Shift+U / Shift+I mark unread / read.
 */
export function ConversationList({ view, label, selectedThreadId }: Props) {
  const list = useConversations(view, label);
  const act = useMailAction();
  const prefetch = usePrefetchThread();
  const now = useNow(60_000);
  const scrollRef = useRef<HTMLDivElement>(null);
  const items = useMemo<Conversation[]>(
    () => list.data?.pages.flatMap((p) => p.items) ?? [],
    [list.data],
  );
  const sync = list.data?.pages[0]?.sync;
  const [focusIndex, setFocusIndex] = useState(0);

  // TanStack Virtual returns functions React Compiler can't memoise safely, so the
  // compiler skips this component; that is expected and harmless.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
    // Lets the first rows render before layout is measured (and in tests).
    initialRect: { width: 400, height: 800 },
  });
  const virtualItems = virtualizer.getVirtualItems();

  // Load the next page when the last rows come into view.
  const lastIndex = virtualItems[virtualItems.length - 1]?.index ?? 0;
  useEffect(() => {
    if (lastIndex >= items.length - 5 && list.hasNextPage && !list.isFetchingNextPage) {
      void list.fetchNextPage();
    }
  }, [lastIndex, items.length, list]);

  useEffect(() => {
    if (focusIndex >= items.length && items.length > 0) setFocusIndex(items.length - 1);
  }, [focusIndex, items.length]);

  const focusRow = (index: number) => {
    const next = Math.max(0, Math.min(items.length - 1, index));
    setFocusIndex(next);
    virtualizer.scrollToIndex(next);
    requestAnimationFrame(() => {
      const id = items[next]?.threadId;
      if (id)
        scrollRef.current
          ?.querySelector<HTMLElement>(`[data-thread-id="${CSS.escape(id)}"]`)
          ?.focus();
    });
  };

  const onKeyDown = (c: Conversation, index: number) => (e: KeyboardEvent<HTMLAnchorElement>) => {
    const run = (action: MailAction) => {
      e.preventDefault();
      act(action, [c.threadId]);
    };
    if (e.key === "ArrowDown" || e.key === "j") {
      e.preventDefault();
      focusRow(index + 1);
    } else if (e.key === "ArrowUp" || e.key === "k") {
      e.preventDefault();
      focusRow(index - 1);
    } else if (e.key === "e") {
      run(view === "archive" ? { kind: "unarchive" } : { kind: "archive" });
    } else if (e.key === "#") {
      run(view === "trash" ? { kind: "restore" } : { kind: "trash" });
    } else if (e.key === "s") {
      run({ kind: "star", starred: !c.isStarred });
    } else if (e.key === "U" && e.shiftKey) {
      run({ kind: "read", read: false });
    } else if (e.key === "I" && e.shiftKey) {
      run({ kind: "read", read: true });
    }
  };

  if (list.isPending) {
    return (
      <div aria-busy="true" aria-label="Loading conversations" className="flex flex-col">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2 border-b px-4 py-3">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-3 w-full" />
          </div>
        ))}
      </div>
    );
  }
  if (list.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 p-6">
        <p className="flex items-center gap-2">
          <WarningCircle aria-hidden className="text-destructive" /> We couldn&apos;t load your
          mail.
        </p>
        <Button variant="outline" onClick={() => void list.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (sync && !sync.connected) {
    return (
      <EmptyState
        Icon={Mail}
        title="Connect Gmail to see your mail here"
        help="It takes about a minute. OneDesk never sends anything without you."
        action={{ label: "Connect Gmail", to: "/integrations" }}
      />
    );
  }
  if (items.length === 0) {
    if (sync?.importing) {
      return (
        <div role="status" className="flex flex-col items-center gap-3 p-10 text-center">
          <Spinner aria-hidden className="size-6" />
          <p className="text-label">Bringing in your mail…</p>
          <p className="text-muted-foreground max-w-xs">
            OneDesk is copying the last 90 days from Gmail. This can take a few minutes; new mail
            appears as it arrives.
          </p>
        </div>
      );
    }
    const empty = EMPTY[view];
    const Icon = view === "starred" ? Star : view === "trash" ? Trash : MailOpen;
    return <EmptyState Icon={Icon} title={empty.title} help={empty.help} />;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {sync?.importing ? (
        <p
          role="status"
          className="text-small text-muted-foreground flex items-center gap-2 border-b px-4 py-2"
        >
          <CloudSync aria-hidden className="size-4" /> Still bringing in older mail…
        </p>
      ) : null}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto"
        data-testid="conversation-scroller"
      >
        <div
          role="list"
          aria-label="Conversations"
          className="relative w-full"
          style={{ height: virtualizer.getTotalSize() }}
        >
          {virtualItems.map((row) => {
            const c = items[row.index]!;
            return (
              <div
                key={c.threadId}
                role="listitem"
                aria-setsize={list.hasNextPage ? -1 : items.length}
                aria-posinset={row.index + 1}
                className="absolute top-0 left-0 w-full"
                style={{ height: row.size, transform: `translateY(${row.start}px)` }}
              >
                <ConversationRow
                  conversation={c}
                  view={view}
                  search={{ ...(view === "inbox" ? {} : { view }), ...(label ? { label } : {}) }}
                  selected={c.threadId === selectedThreadId}
                  focused={row.index === focusIndex}
                  now={now}
                  onAction={(action) => act(action, [c.threadId])}
                  onPrefetch={() => prefetch(c.threadId)}
                  onFocus={() => setFocusIndex(row.index)}
                  onKeyDown={onKeyDown(c, row.index)}
                />
              </div>
            );
          })}
        </div>
        {list.isFetchingNextPage ? (
          <p className="text-small text-muted-foreground flex items-center justify-center gap-2 py-3">
            <Spinner aria-hidden /> Loading more…
          </p>
        ) : null}
      </div>
    </div>
  );
}
