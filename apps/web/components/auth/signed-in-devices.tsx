"use client";

import { useClerk } from "@clerk/nextjs";
import { Laptop, LogOut, SmartphoneDevice } from "iconoir-react";
import { useState } from "react";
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
import { Skeleton } from "~/components/ui/skeleton";
import { revokeErrorMessage, useRevokeSessions, useSessions } from "~/hooks/api/auth";
import type { RouterOutputs } from "@repo/trpc/client";
import { formatAgo } from "~/lib/format";
import { notify } from "~/lib/notify";

type Session = RouterOutputs["auth"]["sessions"][number];

/** "Chrome on Windows", "Safari", "Unknown browser". */
export function deviceName(device: Session["device"]): string {
  const browser = device.browser?.trim() || "Unknown browser";
  const type = device.deviceType?.trim();
  return type ? `${browser} on ${type}` : browser;
}

function place(device: Session["device"]): string | null {
  return [device.city, device.country].filter(Boolean).join(", ") || null;
}

type Pending = { ids: string[]; title: string; description: string; action: string };

/**
 * Settings → Account (T1.22, PRD FR-A7): every device signed in to this account,
 * this one first. Other devices can be signed out after a confirmation; this device
 * signs out through Clerk like the sidebar's Log out.
 */
export function SignedInDevices() {
  const { signOut } = useClerk();
  const sessions = useSessions();
  const revoke = useRevokeSessions();
  const [pending, setPending] = useState<Pending | null>(null);
  const now = new Date();

  const others = sessions.data?.filter((s) => !s.isCurrent) ?? [];

  const confirm = () => {
    if (!pending) return;
    const { ids } = pending;
    setPending(null);
    revoke.mutate(ids, {
      onSuccess: () =>
        notify.success(ids.length === 1 ? "Device signed out." : "Other devices signed out."),
      onError: (error) => notify.error(revokeErrorMessage(error)),
    });
  };

  return (
    <section aria-labelledby="devices-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="devices-heading" className="text-h2">
            Where you&apos;re signed in
          </h2>
          <p className="text-muted-foreground">
            Sign out any device you don&apos;t recognise, then change your password.
          </p>
        </div>
        {others.length > 1 ? (
          <Button
            variant="outline"
            disabled={revoke.isPending}
            onClick={() =>
              setPending({
                ids: others.map((s) => s.id),
                title: `Sign out ${others.length} other devices?`,
                description: "They'll need to sign in again. This device stays signed in.",
                action: "Sign out others",
              })
            }
          >
            Sign out all other devices
          </Button>
        ) : null}
      </div>

      {sessions.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading devices">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      ) : sessions.isError ? (
        <div
          role="alert"
          className="bg-card flex items-center justify-between gap-3 rounded-xl border p-4"
        >
          <p>We couldn&apos;t load your devices.</p>
          <Button variant="outline" onClick={() => void sessions.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <ul className="bg-card divide-y rounded-xl border" aria-label="Signed-in devices">
          {sessions.data.map((session) => {
            const name = deviceName(session.device);
            const where = place(session.device);
            const Icon = session.device.isMobile ? SmartphoneDevice : Laptop;
            return (
              <li key={session.id} className="flex flex-wrap items-center gap-3 p-4">
                <span className="bg-muted text-muted-foreground flex size-10 items-center justify-center rounded-lg">
                  <Icon aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-label flex flex-wrap items-center gap-2">
                    {name}
                    {session.isCurrent ? (
                      <span className="bg-chip-primary text-primary-strong text-meta rounded-full px-2 py-0.5">
                        This device
                      </span>
                    ) : null}
                  </p>
                  <p className="text-meta text-muted-foreground">
                    {[
                      where,
                      session.isCurrent
                        ? "Active now"
                        : `Active ${formatAgo(session.lastActiveAt, now)}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {session.isCurrent ? (
                  <Button variant="ghost" onClick={() => void signOut({ redirectUrl: "/" })}>
                    <LogOut aria-hidden />
                    Sign out
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    disabled={revoke.isPending}
                    aria-label={`Sign out ${name}`}
                    onClick={() =>
                      setPending({
                        ids: [session.id],
                        title: `Sign out ${name}?`,
                        description: "It'll need to sign in again to use OneDesk.",
                        action: "Sign out",
                      })
                    }
                  >
                    Sign out
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pending?.title}</AlertDialogTitle>
            <AlertDialogDescription>{pending?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirm}>{pending?.action}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
