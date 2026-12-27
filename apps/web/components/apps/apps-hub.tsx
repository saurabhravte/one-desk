"use client";

import { Link } from "@tanstack/react-router";
import { NavArrowRight } from "iconoir-react";
import { APP_INFO } from "~/components/integrations/apps";
import { StatusChip } from "~/components/integrations/status-chip";
import { useIntegrations } from "~/hooks/api/integrations";
import { errorMessage } from "~/lib/error-message";
import { ListSkeleton, Problem } from "./shared";

/**
 * /app/apps (Phase 6): every work app in one place. Connected apps open their page; the
 * others open the same page, which explains the app and offers the Connect guide.
 */
export function AppsHub() {
  const { data, isPending, isError, error, refetch } = useIntegrations();
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-6 px-4 pb-10 sm:px-6">
      <title>Apps · OneDesk</title>
      <header className="flex flex-col gap-1 pt-2">
        <h1 className="text-h1">Apps</h1>
        <p className="text-muted-foreground">
          Your files, sheets, documents, chats and issues, next to your mail and calendar.
        </p>
      </header>
      {isPending ? (
        <ListSkeleton />
      ) : isError ? (
        <Problem message={errorMessage(error)} onRetry={() => void refetch()} />
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.apps.map((app) => {
            const { Icon, blurb, page } = APP_INFO[app.provider];
            return (
              <li key={app.provider} aria-label={app.name}>
                <Link
                  to={page}
                  className="bg-card hover:border-primary/40 focus-visible:ring-ring/50 flex h-full flex-col gap-3 rounded-xl border p-5 outline-none focus-visible:ring-[3px]"
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="bg-chip-primary text-primary-strong flex size-10 items-center justify-center rounded-lg">
                      <Icon aria-hidden />
                    </span>
                    <StatusChip status={app.status} />
                  </span>
                  <span className="text-h3">{app.name}</span>
                  <span className="text-small text-muted-foreground flex-1">{blurb}</span>
                  <span className="text-label text-primary-strong flex items-center gap-1">
                    {app.status === "connected" ? "Open" : "Set up"}
                    <NavArrowRight aria-hidden className="size-4" />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
