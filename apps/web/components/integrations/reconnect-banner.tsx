"use client";

import { useRouterState } from "@tanstack/react-router";
import { WarningTriangle } from "iconoir-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import {
  useIntegrations,
  type ConnectableProvider,
  type IntegrationApp,
} from "~/hooks/api/integrations";
import { ConnectSheet } from "./connect-sheet";

/**
 * T2.5 / DESIGN §10 "Needs reconnect": a banner across the app while an app that
 * used to work has lost access. Reconnect opens the same guide and comes back to
 * the page the person was on.
 */
export function ReconnectBanner() {
  const { data } = useIntegrations();
  const location = useRouterState({ select: (s) => s.location });
  const [open, setOpen] = useState<ConnectableProvider | null>(null);

  const lost = (data?.apps ?? []).filter(
    (a): a is IntegrationApp & { provider: ConnectableProvider } =>
      a.available && a.status === "needs_reconnect",
  );
  // The Connect apps page shows the same thing on each card.
  if (lost.length === 0 || location.pathname.startsWith("/integrations")) return null;

  const returnTo = `/app${location.pathname === "/" ? "" : location.pathname}${location.searchStr}`;
  const app = lost.find((a) => a.provider === open);

  return (
    <div
      role="status"
      className="border-destructive/30 bg-destructive/5 mx-4 mb-4 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 sm:mx-6"
    >
      <WarningTriangle aria-hidden className="text-destructive size-5 shrink-0" />
      <p className="min-w-0 flex-1">
        {lost.length === 1
          ? `${lost[0]!.name} needs reconnecting. OneDesk can't reach it any more.`
          : `${lost.map((a) => a.name).join(" and ")} need reconnecting.`}
      </p>
      <div className="flex gap-2">
        {lost.map((a) => (
          <Button key={a.provider} size="sm" onClick={() => setOpen(a.provider)}>
            Reconnect {a.name}
          </Button>
        ))}
      </div>
      {app ? (
        <ConnectSheet
          app={app}
          open
          onOpenChange={(o) => !o && setOpen(null)}
          returnTo={returnTo}
        />
      ) : null}
    </div>
  );
}
