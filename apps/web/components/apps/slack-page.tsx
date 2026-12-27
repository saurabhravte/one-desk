"use client";

import { useQuery } from "@tanstack/react-query";
import { Hashtag, Lock, Send } from "iconoir-react";
import { useId, useState, type FormEvent } from "react";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { Textarea } from "~/components/ui/textarea";
import { APP_STALE_MS, useSlackPost, type SlackChannel } from "~/hooks/api/apps";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { useTRPC } from "~/trpc/client";
import { AppFrame, ConfirmDialog, QueryView, when } from "./shared";

/**
 * /app/apps/slack (T6.5): your channels, their latest messages, and posting after a
 * confirm step. Messages are shown as plain text (never as HTML).
 */
export function SlackPage() {
  return (
    <AppFrame provider="slack">
      <SlackBody />
    </AppFrame>
  );
}

function SlackBody() {
  const trpc = useTRPC();
  const channels = useQuery({ ...trpc.slack.channels.queryOptions(), staleTime: APP_STALE_MS });
  const [picked, setPicked] = useState<SlackChannel | null>(null);
  const current = picked ?? channels.data?.items.find((c) => c.isMember) ?? null;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]">
      <nav aria-label="Channels" className="flex flex-col gap-3">
        <QueryView query={channels} isEmpty={(d) => d.items.length === 0} empty="No channels yet.">
          {(data) => (
            <ul className="bg-card flex flex-col rounded-xl border p-1.5">
              {data.items.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    aria-current={current?.id === c.id ? "true" : undefined}
                    onClick={() => setPicked(c)}
                    className="hover:bg-muted/60 aria-[current=true]:bg-muted text-small flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left"
                  >
                    {c.isPrivate ? (
                      <Lock aria-label="Private" className="size-4 shrink-0" />
                    ) : (
                      <Hashtag aria-hidden className="size-4 shrink-0" />
                    )}
                    <span className="truncate">{c.name}</span>
                    {!c.isMember ? (
                      <span className="text-meta text-muted-foreground ml-auto">not joined</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      </nav>
      {current ? <Channel key={current.id} channel={current} /> : null}
    </div>
  );
}

function Channel({ channel }: { channel: SlackChannel }) {
  const trpc = useTRPC();
  const history = useQuery({
    ...trpc.slack.history.queryOptions({ channel: channel.id }),
    staleTime: APP_STALE_MS,
  });
  return (
    <section aria-label={`#${channel.name}`} className="flex min-w-0 flex-col gap-4">
      <h2 className="text-h3">#{channel.name}</h2>
      <QueryView
        query={history}
        isEmpty={(d) => d.items.length === 0}
        empty="No messages here yet."
      >
        {(data) => (
          <ol className="bg-card flex max-h-[55vh] flex-col-reverse gap-3 overflow-y-auto rounded-xl border p-4">
            {data.items.map((m) => (
              <li key={m.ts} className="flex flex-col gap-0.5">
                <p className="text-meta text-muted-foreground">
                  <span className="text-label text-foreground">{m.author}</span>
                  {m.at ? ` · ${when(m.at)}` : ""}
                </p>
                <p className="text-small break-words whitespace-pre-wrap">{m.text}</p>
              </li>
            ))}
          </ol>
        )}
      </QueryView>
      {channel.isMember ? (
        <Composer channel={channel} />
      ) : (
        <p className="text-small text-muted-foreground">
          Join #{channel.name} in Slack to post here.
        </p>
      )}
    </section>
  );
}

function Composer({ channel }: { channel: SlackChannel }) {
  const id = useId();
  const post = useSlackPost();
  const [text, setText] = useState("");
  const [confirming, setConfirming] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return notify.error("Write a message first.");
    setConfirming(true);
  };
  const go = () => {
    setConfirming(false);
    post.mutate(
      { channel: channel.id, text: text.trim() },
      {
        onSuccess: () => {
          notify.success(`Posted in #${channel.name}.`);
          setText("");
        },
        onError: (error) => notify.error(errorMessage(error, "That didn't post. Try again.")),
      },
    );
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <Label htmlFor={id}>Message to #{channel.name}</Label>
      <Textarea id={id} rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      <Button type="submit" className="self-end" disabled={post.isPending}>
        <Send aria-hidden /> {post.isPending ? "Posting…" : "Post…"}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Post in #${channel.name}?`}
        description="Everyone in the channel sees it straight away. You can delete it later in Slack."
        confirmLabel="Post"
        onConfirm={go}
      >
        <p className="text-small bg-muted/50 rounded-lg p-3 break-words whitespace-pre-wrap">
          {text.trim()}
        </p>
      </ConfirmDialog>
    </form>
  );
}
