"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { NavArrowLeft, OpenNewWindow, Search, WarningCircle } from "iconoir-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { ConnectSheet } from "~/components/integrations/connect-sheet";
import { APP_INFO, type Provider } from "~/components/integrations/apps";
import { StatusChip } from "~/components/integrations/status-chip";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Skeleton } from "~/components/ui/skeleton";
import { useIntegrations } from "~/hooks/api/integrations";
import { safeLink } from "~/hooks/api/apps";
import { errorMessage } from "~/lib/error-message";

export type AppProvider = Exclude<Provider, "gmail" | "google_calendar">;

/**
 * The frame of every app page (T6.1–T6.7): title, a way back to all apps, and the
 * connection gate. The page's content shows only while the app is connected; before that
 * the person sees what the app does and the same step-by-step Connect guide (T6.8).
 */
export function AppFrame({
  provider,
  title,
  actions,
  children,
}: {
  provider: AppProvider;
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { data, isPending, isError, error, refetch } = useIntegrations();
  const app = data?.apps.find((a) => a.provider === provider);
  const info = APP_INFO[provider];
  const name = app?.name ?? title ?? "";
  const connected = app?.status === "connected";

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-5 px-4 pb-10 sm:px-6">
      <title>{`${name} · OneDesk`}</title>
      <header className="flex flex-col gap-2 pt-2">
        <Link
          to="/apps"
          className="text-meta text-muted-foreground hover:text-foreground flex w-fit items-center gap-1"
        >
          <NavArrowLeft aria-hidden className="size-4" /> All apps
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-h1 flex items-center gap-3">
            <span className="bg-chip-primary text-primary-strong flex size-10 items-center justify-center rounded-lg">
              <info.Icon aria-hidden />
            </span>
            {name}
          </h1>
          {connected ? actions : null}
        </div>
        <p className="text-muted-foreground">{info.blurb}</p>
      </header>

      {isPending ? (
        <ListSkeleton />
      ) : isError ? (
        <Problem message={errorMessage(error)} onRetry={() => void refetch()} />
      ) : !app ? null : connected ? (
        children
      ) : (
        <NotConnected provider={provider} app={app} configured={data.configured} />
      )}
    </div>
  );
}

function NotConnected({
  provider,
  app,
  configured,
}: {
  provider: AppProvider;
  app: NonNullable<ReturnType<typeof useIntegrations>["data"]>["apps"][number];
  configured: boolean;
}) {
  const [open, setOpen] = useState(false);
  const info = APP_INFO[provider];
  const reconnect = app.status === "needs_reconnect";
  return (
    <section
      aria-labelledby="connect-heading"
      className="bg-card flex max-w-xl flex-col gap-4 rounded-xl border p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="connect-heading" className="text-h3">
          {reconnect ? `${app.name} needs reconnecting` : `Connect ${app.name} to use it here`}
        </h2>
        <StatusChip status={app.status} />
      </div>
      <ul className="text-small flex list-disc flex-col gap-1 pl-5">
        {info.will.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {app.errorMessage ? <p className="text-small text-destructive">{app.errorMessage}</p> : null}
      {!configured ? (
        <p className="text-small text-muted-foreground">
          Connecting apps isn&apos;t set up on this OneDesk server yet.
        </p>
      ) : null}
      <div>
        <Button disabled={!configured} onClick={() => setOpen(true)}>
          {reconnect ? `Reconnect ${app.name}` : `Connect ${app.name}`}
        </Button>
      </div>
      {open ? (
        <ConnectSheet app={app} open onOpenChange={setOpen} returnTo={`/app${info.page}`} />
      ) : null}
    </section>
  );
}

/** "Are you sure?" before anything is written to an app. Names exactly what happens. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel>Go back</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{confirmLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** A search field that searches when submitted (Enter or the button), not on every key. */
export function SearchBox({
  label,
  placeholder,
  onSearch,
}: {
  label: string;
  placeholder: string;
  onSearch: (query: string) => void;
}) {
  const id = useId();
  const [value, setValue] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSearch(value.trim());
  };
  return (
    <form role="search" onSubmit={submit} className="flex max-w-md gap-2">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Input
        id={id}
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button type="submit" variant="outline" aria-label="Search">
        <Search aria-hidden />
      </Button>
    </form>
  );
}

/** Loading, failed and empty states for one query, in plain words (DESIGN §10–11). */
export function QueryView<T, E = unknown>({
  query,
  isEmpty,
  empty,
  children,
}: {
  query: UseQueryResult<T, E>;
  isEmpty: (data: T) => boolean;
  empty: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return <ListSkeleton />;
  if (query.isError)
    return <Problem message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  if (isEmpty(query.data))
    return <p className="text-muted-foreground bg-card rounded-xl border p-6">{empty}</p>;
  return <>{children(query.data)}</>;
}

export function Problem({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="bg-card flex flex-wrap items-center gap-3 rounded-xl border p-4">
      <WarningCircle aria-hidden className="text-destructive shrink-0" />
      <p className="min-w-0 flex-1">{message}</p>
      {onRetry ? (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function ListSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-12 w-full rounded-lg" />
      ))}
    </div>
  );
}

/** Opens a link from an app in a new tab; shows plain text when the link isn't https. */
export function OpenLink({ href, children }: { href: string | null; children: ReactNode }) {
  const safe = safeLink(href);
  if (!safe) return <span>{children}</span>;
  return (
    <a
      href={safe}
      target="_blank"
      rel="noopener noreferrer"
      className="hover:text-primary-strong inline-flex items-center gap-1 underline-offset-2 hover:underline"
    >
      {children}
      <OpenNewWindow aria-hidden className="size-3.5 shrink-0 opacity-60" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

/** "24 Dec, 10:00" in the person's own time zone and language. */
export function when(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}
