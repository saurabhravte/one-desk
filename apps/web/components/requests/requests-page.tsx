"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowUp, LightBulb } from "iconoir-react";
import { useId, useState, type FormEvent } from "react";
import { ListSkeleton, Problem } from "~/components/apps/shared";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Textarea } from "~/components/ui/textarea";
import {
  useCreateRequest,
  useSetRequestStatus,
  useVote,
  type FeatureRequest,
  type RequestStatus,
} from "~/hooks/api/requests";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { QUERY_TIMES } from "~/lib/query-client";
import { cn } from "~/lib/utils";
import { useTRPC } from "~/trpc/client";

const TYPES = { feature: "New feature", improvement: "Improvement", bug: "Problem" } as const;
const STATUS: Record<RequestStatus, { label: string; tone: string }> = {
  open: { label: "Open", tone: "bg-muted text-foreground" },
  planned: { label: "Planned", tone: "bg-chip-primary text-primary-strong" },
  in_progress: { label: "In progress", tone: "bg-highlight/15 text-foreground" },
  done: { label: "Done", tone: "bg-success/15 text-foreground" },
  declined: { label: "Not planned", tone: "bg-muted text-muted-foreground" },
};

/**
 * /app/requests (T7.3, T7.4): suggest something (it shows at once), see everyone's
 * ideas by votes or newest, vote once each. Admins can change a request's status.
 */
export function RequestsPage() {
  const trpc = useTRPC();
  const [sort, setSort] = useState<"top" | "new">("top");
  const list = useQuery(trpc.featureRequests.list.queryOptions({ sort }));
  const me = useQuery({ ...trpc.auth.me.queryOptions(), ...QUERY_TIMES.account });
  const isAdmin = me.data?.user.role === "admin";

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-6 px-4 pb-10 sm:px-6">
      <title>Feature requests · OneDesk</title>
      <header className="flex flex-col gap-1 pt-2">
        <h1 className="text-h1">Feature requests</h1>
        <p className="text-muted-foreground">
          Tell us what would make OneDesk better, and vote for the ideas you want most.
        </p>
      </header>
      <NewRequest />
      <section aria-label="Requests" className="flex flex-col gap-3">
        <div role="group" aria-label="Sort" className="bg-muted flex w-fit rounded-lg p-0.5">
          {(
            [
              ["top", "Most votes"],
              ["new", "Newest"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={sort === value}
              onClick={() => setSort(value)}
              className={cn(
                "text-small rounded-md px-3 py-1",
                sort === value ? "bg-card shadow-sm" : "text-muted-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {list.isPending ? (
          <ListSkeleton />
        ) : list.isError ? (
          <Problem message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
        ) : list.data.items.length === 0 ? (
          <p className="bg-card text-muted-foreground rounded-xl border p-6">
            No requests yet. Be the first to suggest something.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {list.data.items.map((r) => (
              <RequestCard key={r.id} request={r} isAdmin={isAdmin} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function NewRequest() {
  const id = useId();
  const create = useCreateRequest();
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [type, setType] = useState<keyof typeof TYPES>("feature");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 3) return notify.error("Write a few words as the title.");
    const input = { title: title.trim(), details: details.trim(), type };
    setTitle("");
    setDetails("");
    create.mutate(input, {
      onSuccess: () => notify.success("Thanks! Your request is in."),
      onError: (error) => {
        setTitle(input.title);
        setDetails(input.details);
        notify.error(errorMessage(error, "We couldn't send that. Try again."));
      },
    });
  };
  return (
    <form
      onSubmit={submit}
      aria-label="Suggest something"
      className="bg-card flex flex-col gap-3 rounded-xl border p-5"
    >
      <h2 className="text-h3 flex items-center gap-2">
        <LightBulb aria-hidden className="text-highlight" /> Suggest something
      </h2>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-title`}>Title</Label>
          <Input
            id={`${id}-title`}
            value={title}
            maxLength={120}
            placeholder="A short name for your idea"
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-type`}>Kind</Label>
          <Select value={type} onValueChange={(v) => setType(v as keyof typeof TYPES)}>
            <SelectTrigger id={`${id}-type`} className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(TYPES).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-details`}>Details (optional)</Label>
        <Textarea
          id={`${id}-details`}
          rows={3}
          maxLength={2000}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
        />
      </div>
      <Button type="submit" className="self-start">
        Send request
      </Button>
    </form>
  );
}

function RequestCard({ request: r, isAdmin }: { request: FeatureRequest; isAdmin: boolean }) {
  const vote = useVote();
  const setStatus = useSetRequestStatus();
  const pending = r.id.startsWith("pending-");
  const status = STATUS[r.status];
  return (
    <li
      aria-label={r.title}
      className={cn("bg-card flex gap-4 rounded-xl border p-4", pending && "opacity-70")}
    >
      <button
        type="button"
        aria-pressed={r.voted}
        aria-label={`${r.voted ? "Remove your vote for" : "Vote for"} ${r.title}. ${r.votes} ${r.votes === 1 ? "vote" : "votes"}.`}
        disabled={pending}
        onClick={() =>
          vote.mutate(
            { id: r.id, on: !r.voted },
            {
              onError: (error) =>
                notify.error(errorMessage(error, "Your vote didn't count. Try again.")),
            },
          )
        }
        className={cn(
          "flex h-14 w-12 shrink-0 flex-col items-center justify-center rounded-lg border",
          r.voted ? "bg-primary text-primary-foreground border-primary" : "bg-background",
        )}
      >
        <ArrowUp aria-hidden className="size-4" />
        <span className="text-label">{r.votes}</span>
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-label break-words">{r.title}</h3>
          <span className={cn("text-meta rounded-full px-2 py-0.5", status.tone)}>
            {status.label}
          </span>
          <span className="text-meta text-muted-foreground">{TYPES[r.type]}</span>
        </div>
        {r.details ? (
          <p className="text-small text-muted-foreground mt-1 break-words whitespace-pre-wrap">
            {r.details}
          </p>
        ) : null}
        <p className="text-meta text-muted-foreground mt-1">
          {r.author} ·{" "}
          {new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }).format(
            new Date(r.createdAt),
          )}
        </p>
      </div>
      {isAdmin && !pending ? (
        <Select
          value={r.status}
          onValueChange={(v) =>
            setStatus.mutate(
              { id: r.id, status: v as RequestStatus },
              {
                onSuccess: () => notify.success(`Marked as ${STATUS[v as RequestStatus].label}.`),
                onError: (error) => notify.error(errorMessage(error)),
              },
            )
          }
        >
          <SelectTrigger aria-label={`Status of ${r.title}`} className="w-36 self-start">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(STATUS).map(([value, s]) => (
              <SelectItem key={value} value={value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </li>
  );
}
