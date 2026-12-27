"use client";

import { Link } from "@tanstack/react-router";
import { EditPencil, Page } from "iconoir-react";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { useDrafts } from "~/hooks/api/compose";
import { errorMessage } from "~/lib/error-message";
import { formatMailTime } from "~/lib/format";
import { httpStatusOf } from "~/lib/query-client";

/** /app/drafts: drafts live in Gmail; this lists the newest 25 and opens one in compose. */
export function DraftsPage() {
  const drafts = useDrafts();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-h1">Drafts</h1>
        <Button asChild>
          <Link to="/compose">
            <EditPencil aria-hidden /> Write
          </Link>
        </Button>
      </div>

      {drafts.isPending ? (
        <div aria-busy="true" aria-label="Loading drafts" className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      ) : drafts.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border p-4">
          <p>{errorMessage(drafts.error, "Your drafts didn't load. Try again.")}</p>
          {httpStatusOf(drafts.error) === 412 ? (
            <Button asChild variant="outline">
              <Link to="/integrations">Connect Gmail</Link>
            </Button>
          ) : (
            <Button variant="outline" onClick={() => void drafts.refetch()}>
              Try again
            </Button>
          )}
        </div>
      ) : drafts.data.items.length === 0 ? (
        <div className="text-muted-foreground flex flex-col items-center gap-2 rounded-xl border p-10 text-center">
          <Page aria-hidden className="size-8" />
          <p className="text-body">No drafts. Anything you start writing is saved here.</p>
        </div>
      ) : (
        <ul aria-label="Drafts" className="bg-card divide-y rounded-xl border">
          {drafts.data.items.map((d) => (
            <li key={d.draftId}>
              <Link
                to="/compose"
                search={{ draft: d.draftId }}
                className="hover:bg-accent focus-visible:bg-accent flex flex-col gap-0.5 px-4 py-3 outline-none"
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-label truncate">{d.to || "(no recipients)"}</span>
                  <time dateTime={d.updatedAt} className="text-meta text-muted-foreground shrink-0">
                    {formatMailTime(d.updatedAt, new Date(), timeZone)}
                  </time>
                </span>
                <span className="truncate">{d.subject || "(no subject)"}</span>
                <span className="text-small text-muted-foreground truncate">{d.snippet}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
