"use client";

import { Link, Outlet, useMatch, useNavigate } from "@tanstack/react-router";
import { NavArrowDown, Refresh, Search } from "iconoir-react";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Input } from "~/components/ui/input";
import { useSyncMail, type MailView } from "~/hooks/api/gmail";
import { cn } from "~/lib/utils";
import { ConversationList } from "./conversation-list";
import { FOLDERS, TABS, VIEW_TITLE, type InboxSearch } from "./views";

/**
 * /app/inbox layout (T3.4, DESIGN §5): list (400 px) + reading pane from 1024 px; one
 * pane on smaller screens (the list hides while a conversation is open). Syncs Gmail
 * when it opens and when the window regains focus (throttled by the server).
 */
export function InboxLayout({ search }: { search: InboxSearch }) {
  const view = search.view ?? "inbox";
  const { label } = search;
  const thread = useMatch({ from: "/inbox/$threadId", shouldThrow: false });
  const openThreadId = thread?.params.threadId;
  const sync = useSyncMail();
  const { mutate: syncMail } = sync; // stable across renders (TanStack Query)

  useEffect(() => {
    syncMail();
    const onFocus = () => syncMail();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [syncMail]);

  const inTabs = TABS.some((t) => t.view === view);
  return (
    <div className="flex h-[calc(100dvh-4rem)] min-h-0 w-full">
      <section
        aria-label="Mail"
        className={cn(
          "bg-card flex min-h-0 w-full flex-col border-r lg:w-[400px] lg:shrink-0",
          openThreadId ? "hidden lg:flex" : "flex",
        )}
      >
        <div className="flex flex-col gap-3 border-b px-4 pt-3 pb-2">
          <div className="flex items-center justify-between gap-2">
            <FolderMenu view={view} />
            <Button
              size="icon"
              variant="ghost"
              aria-label="Check for new mail"
              disabled={sync.isPending}
              onClick={() => sync.mutate()}
            >
              <Refresh aria-hidden className={sync.isPending ? "animate-spin" : undefined} />
            </Button>
          </div>
          <SearchBox />
          {inTabs ? (
            <nav aria-label="Filter" className="-mx-1 flex gap-1 overflow-x-auto">
              {TABS.map((tab) => (
                <Link
                  key={tab.view}
                  to="/inbox"
                  search={tab.view === "inbox" ? {} : { view: tab.view }}
                  aria-current={tab.view === view ? "page" : undefined}
                  className={cn(
                    "text-small rounded-full px-3 py-1.5 whitespace-nowrap",
                    tab.view === view
                      ? "bg-foreground text-background font-semibold"
                      : "text-muted-foreground hover:bg-accent",
                  )}
                >
                  {tab.label}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>
        <ConversationList
          view={view}
          {...(label ? { label } : {})}
          {...(openThreadId ? { selectedThreadId: openThreadId } : {})}
        />
      </section>
      <section
        aria-label="Reading pane"
        className={cn(
          "min-h-0 min-w-0 flex-1 overflow-y-auto",
          openThreadId ? "block" : "hidden lg:block",
        )}
      >
        <Outlet />
      </section>
    </div>
  );
}

function FolderMenu({ view }: { view: MailView }) {
  const navigate = useNavigate();
  const title = VIEW_TITLE[view];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="text-h2 -ml-2 h-auto px-2 py-1">
          <h1 className="text-h2">{title}</h1>
          <NavArrowDown aria-hidden />
          <span className="sr-only">Choose a folder</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={FOLDERS.some((f) => f.view === view) ? view : "inbox"}
          onValueChange={(next) =>
            void navigate({
              to: "/inbox",
              search: next === "inbox" ? {} : { view: next as MailView },
            })
          }
        >
          {FOLDERS.map((f) => (
            <DropdownMenuRadioItem key={f.view} value={f.view}>
              {f.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {/* Drafts live in Gmail and have their own page. */}
        <DropdownMenuItem onSelect={() => void navigate({ to: "/drafts" })}>
          Drafts
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** T3.8: a plain search box that hands the words to /app/search (full search: Phase 8). */
function SearchBox() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const words = q.trim();
    if (words) void navigate({ to: "/search", search: { q: words.slice(0, 200) } });
  };
  return (
    <form role="search" onSubmit={submit} className="relative">
      <Search
        aria-hidden
        className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2"
      />
      <Input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search mail"
        aria-label="Search mail"
        className="pl-9"
        maxLength={200}
      />
    </form>
  );
}
