"use client";

import { useQuery } from "@tanstack/react-query";
import { GitPullRequest, Plus, WarningCircle } from "iconoir-react";
import { useId, useState, type FormEvent } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet";
import { Textarea } from "~/components/ui/textarea";
import { APP_STALE_MS, useGithubCreateIssue } from "~/hooks/api/apps";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { cn } from "~/lib/utils";
import { useTRPC } from "~/trpc/client";
import { AppFrame, ConfirmDialog, OpenLink, QueryView, when } from "./shared";

const REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;

/** /app/apps/github (T6.6): open issues and pull requests you're part of; open an issue. */
export function GithubPage() {
  const [creating, setCreating] = useState(false);
  return (
    <AppFrame
      provider="github"
      actions={
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden /> New issue
        </Button>
      }
    >
      <GithubBody />
      <NewIssueSheet open={creating} onOpenChange={setCreating} />
    </AppFrame>
  );
}

function GithubBody() {
  const trpc = useTRPC();
  const [kind, setKind] = useState<"issues" | "prs">("issues");
  const items = useQuery({ ...trpc.github.mine.queryOptions({ kind }), staleTime: APP_STALE_MS });
  return (
    <section aria-label="Your work on GitHub" className="flex flex-col gap-4">
      <div role="tablist" aria-label="Show" className="flex gap-1.5">
        {(
          [
            ["issues", "Issues"],
            ["prs", "Pull requests"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={kind === value}
            onClick={() => setKind(value)}
            className={cn(
              "text-small rounded-full border px-3 py-1",
              kind === value ? "bg-primary text-primary-foreground" : "bg-card",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <QueryView
        query={items}
        isEmpty={(d) => d.items.length === 0}
        empty={
          kind === "issues"
            ? "No open issues involve you. Nice."
            : "No open pull requests involve you."
        }
      >
        {(data) => (
          <ul className="bg-card divide-y rounded-xl border">
            {data.items.map((item) => (
              <li key={item.id} className="flex items-start gap-3 px-4 py-3">
                {item.isPullRequest ? (
                  <GitPullRequest aria-hidden className="text-muted-foreground mt-0.5 shrink-0" />
                ) : (
                  <WarningCircle aria-hidden className="text-muted-foreground mt-0.5 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-label break-words">
                    <OpenLink href={item.url}>{item.title}</OpenLink>
                  </p>
                  <p className="text-meta text-muted-foreground">
                    {item.repo} #{item.number}
                    {item.updatedAt ? ` · updated ${when(item.updatedAt)}` : ""}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </section>
  );
}

function NewIssueSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const id = useId();
  const create = useGithubCreateIssue();
  const [repo, setRepo] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [confirming, setConfirming] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!REPO.test(repo.trim())) return notify.error("Write the repository as owner/name.");
    if (!title.trim()) return notify.error("Give the issue a title.");
    setConfirming(true);
  };
  const go = () => {
    setConfirming(false);
    create.mutate(
      { repo: repo.trim(), title: title.trim(), body },
      {
        onSuccess: ({ number }) => {
          notify.success(`Opened issue #${number} in ${repo.trim()}.`);
          setTitle("");
          setBody("");
          onOpenChange(false);
        },
        onError: (error) =>
          notify.error(errorMessage(error, "We couldn't open that issue. Try again.")),
      },
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col gap-0 sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="text-h2">New issue</SheetTitle>
          <SheetDescription>It&apos;s opened on GitHub under your name.</SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-repo`}>Repository</Label>
            <Input
              id={`${id}-repo`}
              placeholder="owner/name"
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-title`}>Title</Label>
            <Input id={`${id}-title`} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-body`}>Details</Label>
            <Textarea
              id={`${id}-body`}
              rows={8}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
          <Button type="submit" className="self-start" disabled={create.isPending}>
            {create.isPending ? "Opening…" : "Open issue…"}
          </Button>
        </form>
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={`Open “${title.trim()}” in ${repo.trim()}?`}
          description="People watching the repository are told about it straight away."
          confirmLabel="Open issue"
          onConfirm={go}
        />
      </SheetContent>
    </Sheet>
  );
}
