"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RouterContext } from "~/router/context";
import type { RouterOutputs } from "@repo/trpc/client";
import { openUrl } from "~/lib/browser";
import { QUERY_TIMES } from "~/lib/query-client";
import { useTRPC, useTRPCClient } from "~/trpc/client";

export type IntegrationsOverview = RouterOutputs["integrations"]["list"];
export type IntegrationApp = IntegrationsOverview["apps"][number];
/** Every app can be connected since Phase 6 (`available` stays in the API for older clients). */
export type ConnectableProvider = IntegrationApp["provider"];

/** How often to re-check while a connection is still being finished by the Hub. */
export const CONNECTING_POLL_MS = 3_000;

/**
 * Every app and its status. Shared by the Connect apps page, the sidebar and the
 * reconnect banner (one request). Polls only while something is "connecting".
 */
export function integrationsOptions(trpc: RouterContext["trpc"]) {
  return {
    ...trpc.integrations.list.queryOptions(),
    ...QUERY_TIMES.integrations,
    refetchInterval: (query: { state: { data: IntegrationsOverview | undefined } }) =>
      query.state.data?.apps.some((a) => a.status === "connecting") ? CONNECTING_POLL_MS : false,
  };
}

export function useIntegrations() {
  const trpc = useTRPC();
  return useQuery(integrationsOptions(trpc));
}

function useInvalidateApps() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: integrationsOptions(trpc).queryKey }),
      queryClient.invalidateQueries({ queryKey: trpc.dashboard.summary.queryOptions().queryKey }),
    ]);
}

/** Gets a Hub link and sends the browser there (the Hub brings people back). */
export function useConnectApp() {
  const client = useTRPCClient();
  return useMutation({
    mutationFn: (input: { provider: ConnectableProvider; returnTo?: string }) =>
      client.integrations.createConnectLink.mutate(input),
    onSuccess: ({ connectUrl }) => openUrl(connectUrl),
  });
}

export function useDisconnectApp() {
  const client = useTRPCClient();
  const invalidate = useInvalidateApps();
  return useMutation({
    mutationFn: (provider: ConnectableProvider) =>
      client.integrations.disconnect.mutate({ provider }),
    onSettled: invalidate,
  });
}

/** For the return page: settles the status and says where to continue. */
export function useFinishConnect() {
  const client = useTRPCClient();
  const invalidate = useInvalidateApps();
  return useMutation({
    mutationFn: () => client.integrations.finishConnect.mutate(),
    onSuccess: invalidate,
  });
}