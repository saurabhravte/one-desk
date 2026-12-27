"use client";

import { useQuery } from "@tanstack/react-query";
import { Plus } from "iconoir-react";
import { useId, useState, type FormEvent } from "react";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet";
import { Textarea } from "~/components/ui/textarea";
import { APP_STALE_MS, useJiraCreate, useJiraTransition, type JiraIssue } from "~/hooks/api/apps";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { useTRPC } from "~/trpc/client";
import { AppFrame, ConfirmDialog, OpenLink, QueryView } from "./shared";

const ISSUE_TYPES = ["Task", "Bug", "Story"] as const;

/** /app/apps/jira (T6.7): issues assigned to you; create one or move one after confirming. */
export function JiraPage() {
  const [creating, setCreating] = useState(false);
  return (
    <AppFrame
      provider="jira"
      actions={
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden /> New issue
        </Button>
      }
    >
      <MyIssues />
      {creating ? <NewIssueSheet open onOpenChange={setCreating} /> : null}
    </AppFrame>
  );
}

function MyIssues() {
  const trpc = useTRPC();
  const issues = useQuery({ ...trpc.jira.mine.queryOptions(), staleTime: APP_STALE_MS });
  return (
    <section aria-label="Assigned to you" className="flex flex-col gap-3">
      <h2 className="text-h3">Assigned to you</h2>
      <QueryView
        query={issues}
        isEmpty={(d) => d.items.length === 0}
        empty="Nothing open is assigned to you."
      >
        {(data) => (
          <ul className="bg-card divide-y rounded-xl border">
            {data.items.map((issue) => (
              <IssueRow key={issue.key} issue={issue} />
            ))}
          </ul>
        )}
      </QueryView>
    </section>
  );
}

function IssueRow({ issue }: { issue: JiraIssue }) {
  const trpc = useTRPC();
  const [menuOpen, setMenuOpen] = useState(false);
  const [move, setMove] = useState<{ id: string; name: string } | null>(null);
  const transition = useJiraTransition();
  const transitions = useQuery({
    ...trpc.jira.transitions.queryOptions({ key: issue.key }),
    enabled: menuOpen,
    staleTime: APP_STALE_MS,
  });

  const go = () => {
    if (!move) return;
    const target = move;
    setMove(null);
    transition.mutate(
      { key: issue.key, transitionId: target.id, transitionName: target.name },
      {
        onSuccess: () => notify.success(`Moved ${issue.key} to “${target.name}”.`),
        onError: (error) => notify.error(errorMessage(error, "We couldn't move it. Try again.")),
      },
    );
  };

  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-label break-words">
          <OpenLink href={issue.url}>
            {issue.key} · {issue.summary}
          </OpenLink>
        </p>
        <p className="text-meta text-muted-foreground">
          {issue.project}
          {issue.priority ? ` · ${issue.priority} priority` : ""}
        </p>
      </div>
      <span className="text-meta bg-muted rounded-full px-2 py-0.5">{issue.status}</span>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="outline" disabled={transition.isPending}>
            {transition.isPending ? "Moving…" : "Move…"}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Move {issue.key} to</DropdownMenuLabel>
          {transitions.isPending ? (
            <DropdownMenuItem disabled>Loading…</DropdownMenuItem>
          ) : transitions.isError ? (
            <DropdownMenuItem disabled>{errorMessage(transitions.error)}</DropdownMenuItem>
          ) : transitions.data.items.length === 0 ? (
            <DropdownMenuItem disabled>No moves available</DropdownMenuItem>
          ) : (
            transitions.data.items.map((t) => (
              <DropdownMenuItem key={t.id} onSelect={() => setMove(t)}>
                {t.name}
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={move !== null}
        onOpenChange={(open) => !open && setMove(null)}
        title={`Move ${issue.key} to “${move?.name ?? ""}”?`}
        description="It changes in Jira straight away, and people watching the issue are told."
        confirmLabel="Move issue"
        onConfirm={go}
      />
    </li>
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
  const trpc = useTRPC();
  const projects = useQuery({ ...trpc.jira.projects.queryOptions(), staleTime: APP_STALE_MS });
  const create = useJiraCreate();
  const [projectKey, setProjectKey] = useState("");
  const [issueType, setIssueType] = useState<string>("Task");
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [confirming, setConfirming] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!projectKey) return notify.error("Pick a project.");
    if (!summary.trim()) return notify.error("Write a short summary.");
    setConfirming(true);
  };
  const go = () => {
    setConfirming(false);
    create.mutate(
      { projectKey, issueType, summary: summary.trim(), description },
      {
        onSuccess: ({ key }) => {
          notify.success(`Created ${key}.`);
          onOpenChange(false);
        },
        onError: (error) =>
          notify.error(errorMessage(error, "We couldn't create that issue. Try again.")),
      },
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col gap-0 sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="text-h2">New Jira issue</SheetTitle>
          <SheetDescription>It&apos;s created in Jira under your name.</SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-project`}>Project</Label>
            <Select value={projectKey} onValueChange={setProjectKey}>
              <SelectTrigger id={`${id}-project`} aria-label="Project">
                <SelectValue
                  placeholder={projects.isPending ? "Loading projects…" : "Pick a project"}
                />
              </SelectTrigger>
              <SelectContent>
                {(projects.data?.items ?? []).map((p) => (
                  <SelectItem key={p.key} value={p.key}>
                    {p.name} ({p.key})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {projects.isError ? (
              <p className="text-small text-destructive">{errorMessage(projects.error)}</p>
            ) : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-type`}>Type</Label>
            <Select value={issueType} onValueChange={setIssueType}>
              <SelectTrigger id={`${id}-type`} aria-label="Type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ISSUE_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-summary`}>Summary</Label>
            <Input
              id={`${id}-summary`}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-description`}>Description</Label>
            <Textarea
              id={`${id}-description`}
              rows={6}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <Button type="submit" className="self-start" disabled={create.isPending}>
            {create.isPending ? "Creating…" : "Create issue…"}
          </Button>
        </form>
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={`Create “${summary.trim()}” in ${projectKey}?`}
          description="It's added to the project straight away."
          confirmLabel="Create issue"
          onConfirm={go}
        />
      </SheetContent>
    </Sheet>
  );
}
