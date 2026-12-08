"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTRPCClient } from "~/trpc/client";

/** Sent once per page load; the server ignores it when nothing changed. */
let sentThisSession = false;

/** The zone this browser is in, e.g. "Asia/Kolkata" (undefined if the browser won't say). */
export function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Tells the server which time zone the person is in, so greetings, "today" and every
 * time on screen match where they are. If it changed, everything is refetched.
 */
export function useTimeZoneSync() {
  const client = useTRPCClient();
  const queryClient = useQueryClient();

  useEffect(() => {
    const timeZone = browserTimeZone();
    if (sentThisSession || !timeZone) return;
    sentThisSession = true;
    client.user.syncTimeZone
      .mutate({ timeZone })
      .then(({ changed }) => {
        if (changed) void queryClient.invalidateQueries();
      })
      .catch(() => {
        sentThisSession = false; // try again on the next page load
      });
  }, [client, queryClient]);
}

/** Tests only. */
export function resetTimeZoneSyncForTests() {
  sentThisSession = false;
}
