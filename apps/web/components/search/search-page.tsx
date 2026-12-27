"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Calendar, InfoCircle, Mail, Search, Xmark } from "iconoir-react";
import { useId, useState } from "react";
import { ListSkeleton, Problem } from "~/components/apps/shared";
import { Badge } from "~/components/ui/badge";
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
import { useLabels } from "~/hooks/api/gmail";
import { browserTimeZone } from "~/hooks/use-time-zone-sync";
import { dateKey } from "~/lib/calendar-dates";
import { errorMessage } from "~/lib/error-message";
import { formatMailTime, formatShortDateTime } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useTRPC } from "~/trpc/client";
import type { RouterInputs, RouterOutputs } from "@repo/trpc/client";

type SearchInput = RouterInputs["search"]["query"];
type SearchResult = RouterOutputs["search"]["query"]["results"][number];
type Scope = "all" | "mail" | "events";
type Filters = {
  from: string;
  after: string;
  before: string;
  hasAttachment: boolean;
  unread: boolean;
  labelId: string;
};

const NO_FILTERS: Filters = {
  from: "",
  after: "",
  before: "",
  hasAttachment: false,
  unread: false,
  labelId: "",
};
const ANY_LABEL = "any";

const SCOPES: { id: Scope; label: string }[] = [
  { id: "all", label: "All" },
  { id: "mail", label: "Mail" },
  { id: "events", label: "Events" },
];

const SOURCE_LABEL = { words: "Words", meaning: "Meaning", gmail: "Gmail" } as const;

/**
 * /app/search (T8.6): plain words plus friendly filters, never operators. Results come
 * from three searches at once (words, meaning, and Gmail itself for older mail) and each
 * shows which one found it.
 */
export function SearchPage({ q }: { q: string | undefined }) {
  const [scope, setScope] = useState<Scope>("all");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const labels = useLabels();

  const label = labels.data?.find((l) => l.id === filters.labelId);
  const input: SearchInput = {
    text: q ?? "",
    scope,
    ...(filters.from.trim() ? { from: filters.from.trim() } : {}),
    ...(filters.after ? { after: filters.after } : {}),
    ...(filters.before ? { before: filters.before } : {}),
    ...(filters.hasAttachment ? { hasAttachment: true } : {}),
    ...(filters.unread ? { unread: true } : {}),
    ...(label ? { label: { id: label.id, name: label.name } } : {}),
  };
  const datesBackwards = Boolean(filters.after && filters.before && filters.after > filters.before);
  const hasFilter = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);
  const ready = (Boolean(q) || hasFilter) && !datesBackwards;

  const set = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    setFilters((f) => ({ ...f, [key]: value }));

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-4xl flex-col gap-5 px-4 pb-10 sm:px-6">
      <title>{q ? `${q} · Search · OneDesk` : "Search · OneDesk"}</title>
      <header className="flex flex-col gap-1 pt-2">
        <h1 className="text-h1">Search</h1>
        <p className="text-muted-foreground">
          Find mail and events by their words or what they mean.
        </p>
      </header>

      {/* The address holds the words (⌘K, the inbox box and Back all set it). */}
      <SearchBox key={q ?? ""} q={q} />

      <div className="flex flex-col gap-3">
        <div role="group" aria-label="Show" className="bg-muted flex w-fit rounded-lg p-0.5">
          {SCOPES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={scope === s.id}
              onClick={() => setScope(s.id)}
              className={cn(
                "text-small rounded-md px-3 py-1",
                scope === s.id ? "bg-card shadow-sm" : "text-muted-foreground",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        <FilterBar
          filters={filters}
          set={set}
          labels={labels.data ?? []}
          datesBackwards={datesBackwards}
          onClear={hasFilter ? () => setFilters(NO_FILTERS) : undefined}
        />
      </div>

      {ready ? (
        <Results input={input} />
      ) : (
        <p className="text-muted-foreground py-8 text-center">
          Type something to search for, or pick a filter.
        </p>
      )}
    </div>
  );
}

function SearchBox({ q }: { q: string | undefined }) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(q ?? "");
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const words = draft.trim().slice(0, 200);
    void navigate({ to: "/search", search: { q: words || undefined } });
  };
  return (
    <form role="search" onSubmit={submit} className="flex gap-2">
      <div className="relative min-w-0 flex-1">
        <Search
          aria-hidden
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
        />
        <Input
          type="search"
          aria-label="Search mail and events"
          placeholder="Try “invoice from Priya” or “offsite plans”"
          value={draft}
          maxLength={200}
          onChange={(e) => setDraft(e.target.value)}
          className="h-11 pl-9"
          autoFocus
        />
      </div>
      <Button type="submit" className="h-11">
        Search
      </Button>
    </form>
  );
}

function FilterBar({
  filters,
  set,
  labels,
  datesBackwards,
  onClear,
}: {
  filters: Filters;
  set: <K extends keyof Filters>(key: K, value: Filters[K]) => void;
  labels: { id: string; name: string }[];
  datesBackwards: boolean;
  onClear: (() => void) | undefined;
}) {
  const id = useId();
  return (
    <fieldset className="bg-card flex flex-wrap items-end gap-3 rounded-xl border p-3">
      <legend className="sr-only">Filters</legend>
      <div className="flex min-w-40 flex-1 flex-col gap-1">
        <Label htmlFor={`${id}-from`} className="text-small">
          From
        </Label>
        <Input
          id={`${id}-from`}
          placeholder="Name or email"
          maxLength={200}
          value={filters.from}
          onChange={(e) => set("from", e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-after`} className="text-small">
          From date
        </Label>
        <Input
          id={`${id}-after`}
          type="date"
          value={filters.after}
          onChange={(e) => set("after", e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-before`} className="text-small">
          To date
        </Label>
        <Input
          id={`${id}-before`}
          type="date"
          value={filters.before}
          aria-invalid={datesBackwards || undefined}
          aria-describedby={datesBackwards ? `${id}-dates` : undefined}
          onChange={(e) => set("before", e.target.value)}
        />
      </div>
      <div className="flex min-w-36 flex-col gap-1">
        <Label htmlFor={`${id}-label`} className="text-small">
          Label
        </Label>
        <Select
          value={filters.labelId || ANY_LABEL}
          onValueChange={(v) => set("labelId", v === ANY_LABEL ? "" : v)}
        >
          <SelectTrigger id={`${id}-label`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY_LABEL}>Any label</SelectItem>
            {labels.map((l) => (
              <SelectItem key={l.id} value={l.id}>
                {l.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center gap-4 pb-2">
        <label className="text-small flex items-center gap-2">
          <input
            type="checkbox"
            className="accent-primary size-4"
            checked={filters.hasAttachment}
            onChange={(e) => set("hasAttachment", e.target.checked)}
          />
          Has attachment
        </label>
        <label className="text-small flex items-center gap-2">
          <input
            type="checkbox"
            className="accent-primary size-4"
            checked={filters.unread}
            onChange={(e) => set("unread", e.target.checked)}
          />
          Unread
        </label>
      </div>
      {onClear ? (
        <Button type="button" variant="ghost" size="sm" onClick={onClear} className="mb-1">
          <Xmark aria-hidden />
          Clear filters
        </Button>
      ) : null}
      {datesBackwards ? (
        <p id={`${id}-dates`} role="alert" className="text-small text-destructive w-full">
          The start date must be on or before the end date.
        </p>
      ) : null}
    </fieldset>
  );
}

function Results({ input }: { input: SearchInput }) {
  const trpc = useTRPC();
  const search = useQuery({
    ...trpc.search.query.queryOptions(input),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  const timeZone = browserTimeZone() ?? "UTC";

  if (search.isPending) return <ListSkeleton />;
  if (search.isError) {
    return (
      <Problem
        message={errorMessage(search.error, "Search didn't work. Try again.")}
        onRetry={() => void search.refetch()}
      />
    );
  }
  const { results, notes, tookMs } = search.data;
  return (
    <section aria-label="Results" aria-busy={search.isFetching} className="flex flex-col gap-3">
      <p className="text-small text-muted-foreground" aria-live="polite">
        {results.length === 0
          ? "Nothing found."
          : `${results.length} ${results.length === 1 ? "result" : "results"} · ${(tookMs / 1000).toFixed(2)} s`}
      </p>
      {notes.map((note) => (
        <p key={note} className="text-small text-muted-foreground flex items-start gap-2">
          <InfoCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
          {note}
        </p>
      ))}
      {results.length > 0 ? (
        <ul className="bg-card divide-y rounded-xl border">
          {results.map((r) => (
            <li key={r.key}>
              <ResultRow result={r} timeZone={timeZone} />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function ResultRow({ result, timeZone }: { result: SearchResult; timeZone: string }) {
  const sources = (
    <span className="flex shrink-0 gap-1" aria-label="Found by">
      {result.sources.map((s) => (
        <Badge key={s} variant="outline" className="text-xs font-normal">
          {SOURCE_LABEL[s]}
        </Badge>
      ))}
    </span>
  );
  const row =
    "hover:bg-muted/50 flex gap-3 px-4 py-3 focus-visible:outline-none focus-visible:ring-2";

  if (result.kind === "mail") {
    return (
      <Link
        to="/inbox/$threadId"
        params={{ threadId: result.threadId }}
        className={cn(row, "items-start")}
      >
        <Mail aria-hidden className="text-muted-foreground mt-1 size-4 shrink-0" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-baseline gap-2">
            <span className={cn("truncate", result.unread && "font-semibold")}>
              {result.subject || "(no subject)"}
            </span>
            {result.unread ? <span className="sr-only">(unread)</span> : null}
            <span className="text-small text-muted-foreground ml-auto shrink-0">
              {formatMailTime(result.at, new Date(), timeZone)}
            </span>
          </span>
          <span className="text-small text-muted-foreground truncate">{result.from}</span>
          {result.snippet ? (
            <span className="text-small text-muted-foreground line-clamp-2">{result.snippet}</span>
          ) : null}
        </span>
        {sources}
      </Link>
    );
  }
  return (
    <Link
      to="/calendar"
      search={{
        view: "week",
        // All-day events start at midnight UTC on their day.
        date: result.allDay
          ? result.startAt.slice(0, 10)
          : dateKey(new Date(result.startAt), timeZone),
      }}
      className={cn(row, "items-start")}
    >
      <Calendar aria-hidden className="text-muted-foreground mt-1 size-4 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate">{result.title || "(no title)"}</span>
        <span className="text-small text-muted-foreground">
          {result.allDay
            ? `${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(result.startAt))} · all day`
            : formatShortDateTime(result.startAt, timeZone)}
          {result.location ? ` · ${result.location}` : null}
        </span>
      </span>
      {sources}
    </Link>
  );
}
