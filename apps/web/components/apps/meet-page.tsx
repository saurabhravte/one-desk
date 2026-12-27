"use client";

import { useQuery } from "@tanstack/react-query";
import { Copy, VideoCamera } from "iconoir-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { APP_STALE_MS, useCreateMeet } from "~/hooks/api/apps";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { useTRPC } from "~/trpc/client";
import { AppFrame, OpenLink, QueryView, when } from "./shared";

/**
 * /app/apps/meet (T6.4): make a meeting link and see recent calls. Making a link only
 * creates an empty meeting room that nobody is invited to, so it needs no confirm step.
 */
export function MeetPage() {
  return (
    <AppFrame provider="google_meet">
      <NewLink />
      <Recent />
    </AppFrame>
  );
}

function NewLink() {
  const create = useCreateMeet();
  const [link, setLink] = useState<string | null>(null);
  const make = () =>
    create.mutate(undefined, {
      onSuccess: ({ url }) => setLink(url),
      onError: (error) => notify.error(errorMessage(error, "We couldn't make a link. Try again.")),
    });
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      notify.success("Link copied.");
    } catch {
      notify.error("We couldn't copy it. Select the link and copy it yourself.");
    }
  };
  return (
    <section aria-label="New meeting" className="bg-card flex flex-col gap-3 rounded-xl border p-5">
      <h2 className="text-h3">Start a meeting</h2>
      <p className="text-muted-foreground">
        Get a Google Meet link to share. Nobody is invited until you send it to them.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={make} disabled={create.isPending}>
          <VideoCamera aria-hidden /> {create.isPending ? "Making a link…" : "Make a meeting link"}
        </Button>
        {link ? (
          <>
            <span className="text-label break-all" aria-live="polite">
              <OpenLink href={link}>{link}</OpenLink>
            </span>
            <Button variant="outline" size="sm" onClick={() => void copy()}>
              <Copy aria-hidden /> Copy link
            </Button>
          </>
        ) : null}
      </div>
    </section>
  );
}

function Recent() {
  const trpc = useTRPC();
  const recent = useQuery({ ...trpc.meet.recent.queryOptions(), staleTime: APP_STALE_MS });
  return (
    <section aria-label="Recent meetings" className="flex flex-col gap-3">
      <h2 className="text-h3">Recent meetings</h2>
      <QueryView
        query={recent}
        isEmpty={(d) => d.items.length === 0}
        empty="No recent meetings yet."
      >
        {(data) => (
          <ul className="bg-card divide-y rounded-xl border">
            {data.items.map((m) => (
              <li key={m.id} className="text-small flex items-center gap-3 px-4 py-3">
                <VideoCamera aria-hidden className="text-muted-foreground" />
                {m.startedAt ? when(m.startedAt) : "Time not known"}
                {m.endedAt ? ` – ${when(m.endedAt)}` : " (still going)"}
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </section>
  );
}
