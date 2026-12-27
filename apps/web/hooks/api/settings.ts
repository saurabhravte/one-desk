"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { RouterInputs, RouterOutputs } from "@repo/trpc/client";
import { useTRPC, useTRPCClient } from "~/trpc/client";

export type Settings = RouterOutputs["settings"]["get"];
export type SettingsChange = RouterInputs["settings"]["update"];

export function settingsOptions(trpc: ReturnType<typeof useTRPC>) {
  return { ...trpc.settings.get.queryOptions(), staleTime: 5 * 60_000 };
}

/** Saves one change at a time; the page shows it at once and puts it back on failure. */
export function useUpdateSettings() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  const key = trpc.settings.get.queryKey();
  return useMutation({
    mutationFn: (change: SettingsChange) => client.settings.update.mutate(change),
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<Settings>(key);
      if (before) queryClient.setQueryData<Settings>(key, { ...before, ...change } as Settings);
      return { before };
    },
    onError: (_e, _c, context) => {
      if (context?.before) queryClient.setQueryData(key, context.before);
    },
    onSuccess: (saved) => queryClient.setQueryData(key, saved),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries(trpc.history.list.pathFilter()),
        // Time zone and week start change what the dashboard and calendar show.
        queryClient.invalidateQueries(trpc.dashboard.summary.pathFilter()),
      ]),
  });
}
