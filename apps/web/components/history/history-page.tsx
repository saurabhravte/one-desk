"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Calendar,
  ChatBubble,
  NavArrowDown,
  Sparks,
  User,
  ViewGrid,
  Mail,
  Undo,
} from "iconoir-react";
import { useId, useMemo, useState, type ComponentType, type SVGProps } from "react";
import { ConfirmDialog, ListSkeleton, Problem } from "~/components/apps/shared";
import { Button } from "~/components/ui/button";
import { ChartBoundary, ChartEmpty, ChartError } from "~/components/charts/chart-states";
import { EvilBarChart } from "~/components/evilcharts/charts/recharts-bar-chart";
import type { ChartConfig } from "~/components/evilcharts/ui/recharts-chart";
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
  HISTORY_PAGE,
  useHistoryUndo,
  type HistoryCategory,
  type HistoryFilters,
  type HistoryItem,
} from "~/hooks/api/history";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { cn } from "~/lib/utils";
import { useTRPC } from "~/trpc/client";

const CATEGORIES: {
  id: HistoryCategory;
  label: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  color: string;
}[] = [
  { id: "mail", label: "Mail", Icon: Mail, color: "var(--chart-1)" },
  { id: "calendar", label: "Calendar", Icon: Calendar, color: "var(--chart-2)" },
  { id: "assistant", label: "Assistant", Icon: Sparks, color: "var(--chart-3)" },
  { id: "apps", label: "Apps", Icon: ViewGrid, color: "var(--chart-4)" },
  { id: "account", label: "Account", Icon: User, color: "var(--chart-5)" },
];
const CATEGORY = Object.fromEntries(CATEGORIES.map((c) => [c.id, c])) as Record<
  HistoryCategory,
  (typeof CATEGORIES)[number]
>;

// Colours are the theme's chart tokens, so light and dark both follow the theme.
const chartConfig = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, { label: c.label, colors: { light: [c.color] } }]),
) as Record<HistoryCategory, ChartConfig[string]>;

/**
 * /app/history (T7.1, T7.2): a chart of what was done per day, filters (kind, who, dates)
 * and the list, newest first, with details and Undo where it's possible.
 */
export function HistoryPage() {
  const [filters, setFilters] = useState<HistoryFilters>({});
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-6 px-4 pb-10 sm:px-6">
      <title>History · OneDesk</title>
      <header className="flex flex-col gap-1 pt-2">
        <h1 className="text-h1">History</h1>
        <p className="text-muted-foreground">
          Everything you and the assistant did in OneDesk, and a way to undo it.
        </p>
      </header>
      <ActivityChart />
      <Filters value={filters} onChange={setFilters} />
      <HistoryList filters={filters} />
    </div>
  );
}

function ActivityChart() {
  const trpc = useTRPC();
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const stats = useQuery(trpc.history.stats.queryOptions({ days }));
  const headingId = useId();
  const data = useMemo(
    () =>
      (stats.data?.days ?? []).map((d) => ({
        ...d,
        label: new Intl.DateTimeFormat(undefined, {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        }).format(new Date(`${d.date}T00:00:00Z`)),
      })),
    [stats.data],
  );
  return (
    <section
      aria-labelledby={headingId}
      className="bg-card flex flex-col gap-4 rounded-xl border p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id={headingId} className="text-h3">
            Activity
          </h2>
          {stats.data ? (
            <p className="text-small text-muted-foreground">
              You did {stats.data.totals.you} · the assistant did {stats.data.totals.assistant}
            </p>
          ) : null}
        </div>
        <div role="group" aria-label="Range" className="bg-muted flex rounded-lg p-0.5">
          {([7, 30, 90] as const).map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={days === n}
              onClick={() => setDays(n)}
              className={cn(
                "text-small rounded-md px-3 py-1",
                days === n ? "bg-card shadow-sm" : "text-muted-foreground",
              )}
            >
              {n} days
            </button>
          ))}
        </div>
      </div>
      {stats.isError ? (
        <ChartError
          className="h-56"
          message={errorMessage(stats.error)}
          onRetry={() => void stats.refetch()}
        />
      ) : stats.data && stats.data.totals.you + stats.data.totals.assistant === 0 ? (
        <ChartEmpty className="h-56" message={`Nothing happened in the last ${days} days.`} />
      ) : (
        <>
          <ChartBoundary
            fallback={(retry) => (
              <ChartError
                className="h-56"
                message="This chart couldn't be drawn. The list below has everything."
                onRetry={retry}
              />
            )}
          >
            {/* Hidden from screen readers: the table below has the same numbers. */}
            <div aria-hidden>
              <EvilBarChart
                config={chartConfig}
                data={data}
                stackType="stacked"
                isLoading={stats.isPending}
                className="aspect-auto h-56 w-full"
                chartProps={{ accessibilityLayer: false, margin: { top: 8, left: 0, right: 4 } }}
              >
                <EvilBarChart.Grid vertical={false} />
                <EvilBarChart.XAxis dataKey="label" minTickGap={16} />
                <EvilBarChart.YAxis interval={0} allowDecimals={false} />
                <EvilBarChart.Tooltip />
                <EvilBarChart.Legend align="left" verticalAlign="bottom" />
                {CATEGORIES.map((c) => (
                  <EvilBarChart.Bar key={c.id} dataKey={c.id} />
                ))}
              </EvilBarChart>
            </div>
          </ChartBoundary>
          {/* The same numbers for screen readers (DESIGN §8: every chart has a text form). */}
          <div className="sr-only">
            <table>
              <caption>Actions per day</caption>
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  {CATEGORIES.map((c) => (
                    <th key={c.id} scope="col">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(stats.data?.days ?? [])
                  .filter((d) => CATEGORIES.some((c) => d[c.id] > 0))
                  .map((d) => (
                    <tr key={d.date}>
                      <th scope="row">{d.date}</th>
                      {CATEGORIES.map((c) => (
                        <td key={c.id}>{d[c.id]}</td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function Filters({
  value,
  onChange,
}: {
  value: HistoryFilters;
  onChange: (next: HistoryFilters) => void;
}) {
  const id = useId();
  const picked = value.categories ?? [];
  const toggle = (c: HistoryCategory) => {
    const next = picked.includes(c) ? picked.filter((x) => x !== c) : [...picked, c];
    onChange({ ...value, categories: next.length ? next : undefined });
  };
  const active = picked.length > 0 || value.source || value.from || value.to;
  return (
    <section aria-label="Filters" className="flex flex-col gap-3">
      <div role="group" aria-label="Kinds" className="flex flex-wrap gap-1.5">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={picked.includes(c.id)}
            onClick={() => toggle(c.id)}
            className={cn(
              "text-small flex items-center gap-1.5 rounded-full border px-3 py-1",
              picked.includes(c.id) ? "bg-primary text-primary-foreground" : "bg-card",
            )}
          >
            <c.Icon aria-hidden className="size-4" />
            {c.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-who`}>Done by</Label>
          <Select
            value={value.source ?? "anyone"}
            onValueChange={(v) =>
              onChange({ ...value, source: v === "anyone" ? undefined : (v as "user" | "ai") })
            }
          >
            <SelectTrigger id={`${id}-who`} className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="anyone">Anyone</SelectItem>
              <SelectItem value="user">You</SelectItem>
              <SelectItem value="ai">The assistant</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-from`}>From</Label>
          <Input
            id={`${id}-from`}
            type="date"
            className="w-40"
            value={value.from ?? ""}
            max={value.to}
            onChange={(e) => onChange({ ...value, from: e.target.value || undefined })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-to`}>To</Label>
          <Input
            id={`${id}-to`}
            type="date"
            className="w-40"
            value={value.to ?? ""}
            min={value.from}
            onChange={(e) => onChange({ ...value, to: e.target.value || undefined })}
          />
        </div>
        {active ? (
          <Button variant="ghost" onClick={() => onChange({})}>
            Clear filters
          </Button>
        ) : null}
      </div>
    </section>
  );
}

function dayHeading(iso: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(iso));
}

function HistoryList({ filters }: { filters: HistoryFilters }) {
  const trpc = useTRPC();
  const list = useInfiniteQuery(
    trpc.history.list.infiniteQueryOptions(
      { ...filters, limit: HISTORY_PAGE },
      { getNextPageParam: (last) => last.nextCursor ?? undefined },
    ),
  );
  if (list.isPending) return <ListSkeleton />;
  if (list.isError)
    return <Problem message={errorMessage(list.error)} onRetry={() => void list.refetch()} />;
  const items = list.data.pages.flatMap((p) => p.items);
  if (items.length === 0) {
    return (
      <p className="bg-card text-muted-foreground rounded-xl border p-6">
        {Object.keys(filters).length
          ? "Nothing matches these filters."
          : "Nothing here yet. What you do in OneDesk shows up here."}
      </p>
    );
  }
  const groups: { day: string; items: HistoryItem[] }[] = [];
  for (const item of items) {
    const day = dayHeading(item.createdAt);
    const last = groups.at(-1);
    if (last?.day === day) last.items.push(item);
    else groups.push({ day, items: [item] });
  }
  return (
    <section aria-label="What happened" className="flex flex-col gap-5">
      {groups.map((g) => (
        <div key={g.day} className="flex flex-col gap-2">
          <h2 className="text-label text-muted-foreground">{g.day}</h2>
          <ul className="bg-card divide-y rounded-xl border">
            {g.items.map((item) => (
              <Entry key={item.id} item={item} />
            ))}
          </ul>
        </div>
      ))}
      {list.hasNextPage ? (
        <Button
          variant="outline"
          className="self-start"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {list.isFetchingNextPage ? "Loading…" : "Show more"}
        </Button>
      ) : null}
    </section>
  );
}

function Entry({ item }: { item: HistoryItem }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const undo = useHistoryUndo();
  const detailsId = useId();
  const { Icon } = CATEGORY[item.category];
  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(
    new Date(item.createdAt),
  );
  const hasDetails = item.details.length > 0 || item.agentSessionId !== null;
  const run = () => {
    setConfirming(false);
    undo.mutate(item.id, {
      onSuccess: ({ message }) => notify.success(message),
      onError: (error) => notify.error(errorMessage(error, "That couldn't be undone. Try again.")),
    });
  };
  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Icon aria-hidden className="text-muted-foreground shrink-0" />
        <div className="min-w-0 flex-1">
          <p
            className={cn("text-label wrap-break-word", item.undoneAt && "line-through opacity-70")}
          >
            {item.summary}
          </p>
          <p className="text-meta text-muted-foreground flex flex-wrap items-center gap-2">
            <time dateTime={item.createdAt}>{time}</time>
            {item.source === "ai" ? (
              <span className="bg-highlight/15 text-foreground flex items-center gap-1 rounded-full px-2">
                <Sparks aria-hidden className="size-3" /> Assistant
              </span>
            ) : null}
            {item.undoneAt ? <span className="bg-muted rounded-full px-2">Undone</span> : null}
          </p>
        </div>
        {hasDetails ? (
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={() => setOpen(!open)}
          >
            Details
            <NavArrowDown
              aria-hidden
              className={cn("transition-transform", open && "rotate-180")}
            />
          </Button>
        ) : null}
        {item.canUndo ? (
          <Button
            variant="outline"
            size="sm"
            disabled={undo.isPending}
            onClick={() => setConfirming(true)}
          >
            <Undo aria-hidden /> {undo.isPending ? "Undoing…" : "Undo"}
          </Button>
        ) : null}
      </div>
      {open ? (
        <dl
          id={detailsId}
          className="text-small bg-muted/40 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg p-3"
        >
          {item.details.map((d) => (
            <div key={d.label} className="contents">
              <dt className="text-muted-foreground">{d.label}</dt>
              <dd>{d.value}</dd>
            </div>
          ))}
          {item.agentSessionId ? (
            <div className="contents">
              <dt className="text-muted-foreground">Conversation</dt>
              <dd>
                <Link
                  to="/ai"
                  search={{ session: item.agentSessionId }}
                  className="flex items-center gap-1 underline-offset-2 hover:underline"
                >
                  <ChatBubble aria-hidden className="size-4" /> Open in the assistant
                </Link>
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Undo this?"
        description={item.undoWarning ?? `“${item.summary}” is reversed straight away.`}
        confirmLabel="Undo"
        onConfirm={run}
      />
    </li>
  );
}
