"use client";

import { useQuery } from "@tanstack/react-query";
import { Plus } from "iconoir-react";
import { useId, useState, type FormEvent } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import { APP_STALE_MS, useAppendRow, type Spreadsheet } from "~/hooks/api/apps";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { cn } from "~/lib/utils";
import { useTRPC } from "~/trpc/client";
import { AppFrame, ConfirmDialog, OpenLink, QueryView, SearchBox, when } from "./shared";

/** Columns offered when a sheet has no header row yet. */
const DEFAULT_COLUMNS = 3;
const MAX_COLUMNS = 26;

/**
 * /app/apps/sheets (T6.2): pick a spreadsheet and a tab, read it as a table, and add a
 * row after confirming. Cells are stored exactly as typed (never run as formulas).
 */
export function SheetsPage() {
  return (
    <AppFrame provider="google_sheets">
      <SheetsBody />
    </AppFrame>
  );
}

function SheetsBody() {
  const trpc = useTRPC();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Spreadsheet | null>(null);
  const list = useQuery({
    ...trpc.sheets.list.queryOptions(query ? { query } : {}),
    staleTime: APP_STALE_MS,
  });

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]">
      <section aria-label="Spreadsheets" className="flex flex-col gap-4">
        <SearchBox
          label="Search spreadsheets"
          placeholder="Search spreadsheets"
          onSearch={setQuery}
        />
        <QueryView
          query={list}
          isEmpty={(d) => d.items.length === 0}
          empty={query ? `No spreadsheets match “${query}”.` : "You don't have any spreadsheets."}
        >
          {(data) => (
            <ul className="bg-card divide-y rounded-xl border">
              {data.items.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    aria-current={picked?.id === s.id ? "true" : undefined}
                    onClick={() => setPicked(s)}
                    className="hover:bg-muted/60 aria-[current=true]:bg-muted flex w-full flex-col items-start gap-0.5 px-4 py-3 text-left"
                  >
                    <span className="text-label">{s.name}</span>
                    {s.modifiedAt ? (
                      <span className="text-meta text-muted-foreground">
                        Changed {when(s.modifiedAt)}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      </section>
      {picked ? (
        <SpreadsheetView key={picked.id} spreadsheet={picked} />
      ) : (
        <p className="text-muted-foreground bg-card rounded-xl border p-6">
          Pick a spreadsheet to see what&apos;s in it.
        </p>
      )}
    </div>
  );
}

function SpreadsheetView({ spreadsheet }: { spreadsheet: Spreadsheet }) {
  const trpc = useTRPC();
  const tabs = useQuery({
    ...trpc.sheets.tabs.queryOptions({ spreadsheetId: spreadsheet.id }),
    staleTime: APP_STALE_MS,
  });
  const [tab, setTab] = useState<string | null>(null);
  const current = tab ?? tabs.data?.tabs[0] ?? null;

  return (
    <section aria-label={spreadsheet.name} className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-h3">{spreadsheet.name}</h2>
        <OpenLink href={spreadsheet.url}>Open in Google Sheets</OpenLink>
      </div>
      <QueryView query={tabs} isEmpty={(d) => d.tabs.length === 0} empty="This file has no tabs.">
        {(data) => (
          <div role="tablist" aria-label="Tabs" className="flex flex-wrap gap-1.5">
            {data.tabs.map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                aria-selected={name === current}
                onClick={() => setTab(name)}
                className={cn(
                  "text-small rounded-full border px-3 py-1",
                  name === current ? "bg-primary text-primary-foreground" : "bg-card",
                )}
              >
                {name}
              </button>
            ))}
          </div>
        )}
      </QueryView>
      {current ? <TabView spreadsheetId={spreadsheet.id} sheet={current} /> : null}
    </section>
  );
}

function TabView({ spreadsheetId, sheet }: { spreadsheetId: string; sheet: string }) {
  const trpc = useTRPC();
  const values = useQuery({
    ...trpc.sheets.read.queryOptions({ spreadsheetId, sheet }),
    staleTime: APP_STALE_MS,
  });
  const header = values.data?.rows[0] ?? [];
  const width = Math.min(
    MAX_COLUMNS,
    Math.max(header.length, ...(values.data?.rows.map((r) => r.length) ?? [0])) || DEFAULT_COLUMNS,
  );

  return (
    <div className="flex flex-col gap-4">
      <QueryView
        query={values}
        isEmpty={(d) => d.rows.length === 0}
        empty="This tab is empty. Add the first row below."
      >
        {(data) => (
          <div className="bg-card overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  {Array.from({ length: width }, (_, i) => (
                    <TableHead key={i}>{data.rows[0]?.[i] ?? ""}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.slice(1).map((row, r) => (
                  <TableRow key={r}>
                    {Array.from({ length: width }, (_, i) => (
                      <TableCell key={i}>{row[i] ?? ""}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {data.truncated ? (
              <p className="text-meta text-muted-foreground border-t px-4 py-2">
                Showing the first rows only. Open the sheet to see everything.
              </p>
            ) : null}
          </div>
        )}
      </QueryView>
      {values.isSuccess ? (
        <AddRow
          key={`${sheet}:${width}`}
          spreadsheetId={spreadsheetId}
          sheet={sheet}
          columns={Array.from({ length: width }, (_, i) => header[i] || `Column ${i + 1}`)}
        />
      ) : null}
    </div>
  );
}

function AddRow({
  spreadsheetId,
  sheet,
  columns,
}: {
  spreadsheetId: string;
  sheet: string;
  columns: string[];
}) {
  const id = useId();
  const append = useAppendRow();
  const [cells, setCells] = useState<string[]>(() => columns.map(() => ""));
  const [confirming, setConfirming] = useState(false);
  const filled = cells.some((c) => c.trim() !== "");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!filled) return notify.error("Fill in at least one cell.");
    setConfirming(true);
  };
  const go = () => {
    setConfirming(false);
    append.mutate(
      { spreadsheetId, sheet, values: cells },
      {
        onSuccess: () => {
          notify.success(`Row added to “${sheet}”.`);
          setCells(columns.map(() => ""));
        },
        onError: (error) =>
          notify.error(errorMessage(error, "We couldn't add that row. Try again.")),
      },
    );
  };

  return (
    <form
      onSubmit={submit}
      aria-label="Add a row"
      className="bg-card flex flex-col gap-3 rounded-xl border p-4"
    >
      <h3 className="text-label">Add a row</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {columns.map((label, i) => (
          <div key={i} className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-${i}`}>{label}</Label>
            <Input
              id={`${id}-${i}`}
              value={cells[i] ?? ""}
              onChange={(e) =>
                setCells((prev) => prev.map((c, j) => (j === i ? e.target.value : c)))
              }
            />
          </div>
        ))}
      </div>
      <Button type="submit" className="self-start" disabled={append.isPending}>
        <Plus aria-hidden /> {append.isPending ? "Adding…" : "Add row…"}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Add this row to “${sheet}”?`}
        description="It goes at the end of the tab straight away, exactly as typed."
        confirmLabel="Add row"
        onConfirm={go}
      >
        <ul className="text-small bg-muted/50 flex flex-col gap-1 rounded-lg p-3">
          {columns.map((label, i) =>
            cells[i]?.trim() ? (
              <li key={i}>
                <span className="text-muted-foreground">{label}:</span> {cells[i]}
              </li>
            ) : null,
          )}
        </ul>
      </ConfirmDialog>
    </form>
  );
}
