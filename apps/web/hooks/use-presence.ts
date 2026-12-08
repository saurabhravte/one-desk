"use client";

import { useEffect } from "react";
import { useTRPCClient } from "~/trpc/client";

const ACTIVE_PING_MS = 60_000;

/**
 * Keeps `users.last_seen_at` current (ARCHITECTURE §14a), so the dashboard's
 * "Missed since you were away" means exactly that: a ping when the tab is hidden or
 * closed, and once a minute while it's in view (the server writes at most once a minute).
 */
export function usePresence() {
  const client = useTRPCClient();

  useEffect(() => {
    const touch = () => {
      client.user.touch.mutate().catch(() => {
        // Best effort: a missed ping only makes "missed" a little longer.
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") touch();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") touch();
    }, ACTIVE_PING_MS);

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", touch);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", touch);
    };
  }, [client]);
}
