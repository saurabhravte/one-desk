"use client";

import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useSyncExternalStore } from "react";
import { Spinner } from "~/components/ui/spinner";
import { isNetworkError } from "~/lib/network-error";

/** True while any query is retrying because the API couldn't be reached. */
export function isWaitingForServer(queryClient: QueryClient): boolean {
  return queryClient
    .getQueryCache()
    .getAll()
    .some(
      ({ state }) =>
        state.fetchStatus === "fetching" &&
        state.fetchFailureCount > 0 &&
        isNetworkError(state.fetchFailureReason),
    );
}

/**
 * A free-plan API sleeps when nobody uses it, and the first request takes up to a
 * minute to wake it. Queries keep retrying meanwhile (lib/query-client); this says
 * why the page is still loading, instead of leaving a bare spinner.
 */
export function ServerWaking() {
  const queryClient = useQueryClient();
  const subscribe = useCallback(
    (onChange: () => void) => queryClient.getQueryCache().subscribe(onChange),
    [queryClient],
  );
  const waiting = useSyncExternalStore(
    subscribe,
    () => isWaitingForServer(queryClient),
    () => false,
  );
  if (!waiting) return null;
  return (
    <div
      role="status"
      className="bg-muted text-small mx-4 mb-2 flex items-center gap-3 rounded-lg px-4 py-3 sm:mx-6"
    >
      <Spinner aria-hidden aria-label={undefined} role={undefined} />
      <p>
        <span className="font-semibold">Waking up the server.</span>{" "}
        <span className="text-muted-foreground">
          It rests when nobody is using it, and can take up to a minute to start.
        </span>
      </p>
    </div>
  );
}
