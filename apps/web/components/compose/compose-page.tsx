"use client";

import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import {
  blankCompose,
  useComposeContext,
  useOpenDraft,
  type ComposeState,
} from "~/hooks/api/compose";
import { errorMessage } from "~/lib/error-message";
import { ComposeForm } from "./compose-form";

export type ComposeSearch = {
  /** Gmail draft id to reopen. */
  draft?: string | undefined;
  /** Reply, reply all or forward of one of the person's messages (emails.id). */
  mode?: "reply" | "replyAll" | "forward" | undefined;
  message?: string | undefined;
};

/**
 * /app/compose (T3.6): a new message, a saved draft (?draft=) or a reply/forward
 * (?mode=&message=). Replies normally open inside the conversation; this page is for
 * links and for the draft that comes back after Undo.
 */
export function ComposePage({ search }: { search: ComposeSearch }) {
  const navigate = useNavigate();
  const openDraft = useOpenDraft();
  const context = useComposeContext();
  const [state, setState] = useState<ComposeState | null>(
    search.draft || (search.mode && search.message) ? null : blankCompose(),
  );
  const [error, setError] = useState<unknown>(null);
  // Load once per page (React may run effects twice in development; forwarding copies
  // attachments, so it must not run twice).
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (search.draft) {
      openDraft.mutate(search.draft, { onSuccess: setState, onError: setError });
    } else if (search.mode && search.message) {
      context.mutate(
        { mode: search.mode, messageId: search.message },
        { onSuccess: setState, onError: setError },
      );
    }
  }, [search, openDraft, context]);

  const close = () => void navigate({ to: "/inbox" });

  if (error) {
    return (
      <div role="alert" className="mx-auto flex max-w-3xl flex-col items-start gap-3 p-6">
        <h1 className="text-h2">{search.draft ? "That draft didn't open" : "That didn't open"}</h1>
        <p className="text-muted-foreground">
          {errorMessage(error, "Check your connection and try again.")}
        </p>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link to="/compose">Write a new message</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link to="/drafts">Your drafts</Link>
          </Button>
        </div>
      </div>
    );
  }
  if (!state) {
    return (
      <div
        aria-busy="true"
        aria-label="Opening the message"
        className="mx-auto flex max-w-3xl flex-col gap-4 p-6"
      >
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  return <ComposeForm initial={state} variant="page" onClose={close} />;
}
