"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSubscription } from "@trpc/tanstack-react-query";
import { useEffect, useState } from "react";
import { useTRPC, useTRPCClient } from "~/trpc/client";

/** Start again this soon after the stream ends (sign-in renewed) or fails. */
const RESTART_AFTER_END_MS = 1_000;
const RESTART_AFTER_ERROR_MS = 10_000;

/**
 * Live updates (T8.3, T8.4): one stream per tab. A message names what changed, and the
 * matching queries are refetched; nothing polls. Each time the stream starts (opening
 * the app, waking a laptop, reconnecting) the server is asked to catch up with Gmail and
 * Calendar, in case a push was missed (Q5). The server ends the stream when the sign-in
 * token expires, and it starts again here with a fresh one.
 */
export function useRealtime() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  const reconcile = useMutation({ mutationFn: () => client.realtime.reconcile.mutate() });
  /** While set, the stream is off and starts again after this many ms. */
  const [pausedFor, setPausedFor] = useState<number | null>(null);
  useEffect(() => {
    if (pausedFor === null) return;
    const timer = setTimeout(() => setPausedFor(null), pausedFor);
    return () => clearTimeout(timer);
  }, [pausedFor]);

  useSubscription(
    trpc.realtime.events.subscriptionOptions(undefined, {
      enabled: pausedFor === null,
      onStarted: () => reconcile.mutate(),
      onComplete: () => setPausedFor(RESTART_AFTER_END_MS),
      onError: () => setPausedFor(RESTART_AFTER_ERROR_MS),
      onData: ({ topic }) => {
        switch (topic) {
          case "mail":
            void queryClient.invalidateQueries(trpc.gmail.pathFilter());
            void queryClient.invalidateQueries(trpc.dashboard.pathFilter());
            break;
          case "calendar":
            void queryClient.invalidateQueries(trpc.calendar.pathFilter());
            void queryClient.invalidateQueries(trpc.dashboard.pathFilter());
            break;
          case "billing":
            void queryClient.invalidateQueries(trpc.billing.pathFilter());
            void queryClient.invalidateQueries(trpc.auth.pathFilter());
            break;
          case "ai":
            void queryClient.invalidateQueries(trpc.ai.pathFilter());
            break;
          case "history":
            void queryClient.invalidateQueries(trpc.history.pathFilter());
            break;
          case "apps":
            void queryClient.invalidateQueries(trpc.integrations.pathFilter());
            break;
        }
      },
    }),
  );
}
