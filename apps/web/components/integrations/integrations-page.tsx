"use client";

import { useSuspenseQuery } from "@tanstack/react-query";
import { InfoCircle } from "iconoir-react";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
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
import {
  integrationsOptions,
  useDisconnectApp,
  type ConnectableProvider,
  type IntegrationApp,
} from "~/hooks/api/integrations";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { useTRPC } from "~/trpc/client";
import { APP_INFO } from "./apps";
import { ConnectSheet } from "./connect-sheet";
import { StatusChip } from "./status-chip";

type Connectable = IntegrationApp & { provider: ConnectableProvider };
const isConnectable = (app: IntegrationApp): app is Connectable => app.available;

/**
 * /app/integrations (T2.4, PRD FR-I1–I4): every app as a card with its status;
 * Connect / Reconnect open the step-by-step guide; Disconnect asks first.
 */
export function IntegrationsPage() {
  const trpc = useTRPC();
  const { data } = useSuspenseQuery(integrationsOptions(trpc));
  const disconnect = useDisconnectApp();
  const [guide, setGuide] = useState<ConnectableProvider | null>(null);
  const [confirm, setConfirm] = useState<Connectable | null>(null);

  const ready = data.apps.filter(isConnectable);
  const later = data.apps.filter((a) => !a.available);
  const guideApp = ready.find((a) => a.provider === guide);

  const doDisconnect = () => {
    if (!confirm) return;
    const { provider, name } = confirm;
    setConfirm(null);
    disconnect.mutate(provider, {
      onSuccess: () => notify.success(`${name} disconnected.`),
      onError: (error) =>
        notify.error(errorMessage(error, `We couldn't disconnect ${name}. Try again.`)),
    });
  };

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-6 px-4 pb-10 sm:px-6">
      <header className="flex flex-col gap-1 pt-2">
        <h1 className="text-h1">Connect apps</h1>
        <p className="text-muted-foreground">
          Bring your work tools into OneDesk. Each one takes about a minute, and you can disconnect
          whenever you like.
        </p>
      </header>

      {!data.configured ? (
        <Alert>
          <InfoCircle aria-hidden />
          <AlertTitle>Connecting apps isn&apos;t set up yet</AlertTitle>
          <AlertDescription>
            This OneDesk server doesn&apos;t have its connection keys yet, so apps can&apos;t be
            connected. Whoever runs OneDesk can add them (see the setup guide,
            &ldquo;Corsair&rdquo;).
          </AlertDescription>
        </Alert>
      ) : null}

      <section aria-labelledby="ready-heading" className="flex flex-col gap-3">
        <h2 id="ready-heading" className="text-h3">
          Ready to connect
        </h2>
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {ready.map((app) => (
            <AppCard
              key={app.provider}
              app={app}
              configured={data.configured}
              busy={disconnect.isPending && disconnect.variables === app.provider}
              onConnect={() => setGuide(app.provider)}
              onDisconnect={() => setConfirm(app)}
            />
          ))}
        </ul>
      </section>

      {later.length > 0 ? (
        <section aria-labelledby="later-heading" className="flex flex-col gap-3">
          <h2 id="later-heading" className="text-h3">
            Coming soon
          </h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {later.map((app) => {
              const { Icon, blurb } = APP_INFO[app.provider];
              return (
                <li
                  key={app.provider}
                  className="bg-card flex items-start gap-3 rounded-xl border p-4"
                >
                  <span className="bg-muted text-muted-foreground flex size-10 shrink-0 items-center justify-center rounded-lg">
                    <Icon aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-label">{app.name}</p>
                    <p className="text-meta text-muted-foreground">{blurb}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {guideApp ? (
        <ConnectSheet app={guideApp} open onOpenChange={(open) => !open && setGuide(null)} />
      ) : null}

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {confirm?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              OneDesk will stop showing {confirm ? APP_INFO[confirm.provider].disconnectStops : ""}.
              Everything stays in your {confirm?.name} account.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <p className="text-small text-muted-foreground">
            To remove access completely, also remove OneDesk at{" "}
            <a
              href={confirm ? APP_INFO[confirm.provider].accessUrl : undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="text-foreground underline"
            >
              {confirm ? APP_INFO[confirm.provider].vendor : ""}&apos;s connected apps page
            </a>
            .
          </p>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={doDisconnect}>Disconnect</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function AppCard({
  app,
  configured,
  busy,
  onConnect,
  onDisconnect,
}: {
  app: Connectable;
  configured: boolean;
  busy: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
}) {
  const { Icon, blurb, vendor } = APP_INFO[app.provider];
  const { status } = app;
  return (
    <li className="bg-card flex flex-col gap-4 rounded-xl border p-5" aria-label={app.name}>
      <div className="flex items-start gap-3">
        <span className="bg-chip-primary text-primary-strong flex size-11 shrink-0 items-center justify-center rounded-lg">
          <Icon aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-h3">{app.name}</h3>
            <StatusChip status={status} />
          </div>
          <p className="text-muted-foreground">{blurb}</p>
        </div>
      </div>

      {status === "connected" && app.accountEmail ? (
        <p className="text-small">
          Connected as <span className="font-semibold">{app.accountEmail}</span>
        </p>
      ) : null}
      {app.errorMessage ? (
        <p className="text-small text-destructive" role="status">
          {app.errorMessage}
        </p>
      ) : null}
      {status === "connecting" ? (
        <p className="text-small text-muted-foreground" role="status">
          Waiting for {vendor} to confirm. This updates by itself.
        </p>
      ) : null}

      <div className="mt-auto flex flex-wrap gap-2">
        {status === "connected" ? (
          <Button variant="outline" disabled={busy || !configured} onClick={onDisconnect}>
            {busy ? "Disconnecting…" : "Disconnect"}
          </Button>
        ) : status === "needs_reconnect" ? (
          <>
            <Button disabled={!configured} onClick={onConnect}>
              Reconnect {app.name}
            </Button>
            <Button variant="ghost" disabled={busy || !configured} onClick={onDisconnect}>
              Disconnect
            </Button>
          </>
        ) : status === "connecting" ? (
          <Button variant="outline" disabled={!configured} onClick={onConnect}>
            Start again
          </Button>
        ) : (
          <Button disabled={!configured} onClick={onConnect}>
            Connect {app.name}
          </Button>
        )}
      </div>
    </li>
  );
}
