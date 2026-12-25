"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { RouterOutputs } from "@repo/trpc/client";
import { QUERY_TIMES } from "~/lib/query-client";
import type { RouterContext } from "~/router/context";
import { useTRPC, useTRPCClient } from "~/trpc/client";

export type AiProviders = RouterOutputs["ai"]["providers"];
export type AiProviderInfo = AiProviders["providers"][number];
export type AiProviderId = AiProviderInfo["id"];
export type AiStatus = AiProviders["status"];

/** Providers, saved keys (last four only) and whether AI works for this person. */
export function aiProvidersOptions(trpc: RouterContext["trpc"]) {
  return { ...trpc.ai.providers.queryOptions(), ...QUERY_TIMES.account };
}

function useRefreshProviders() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: aiProvidersOptions(trpc).queryKey });
}

/** Tries a key with the provider. Nothing is stored. */
export function useCheckAiKey() {
  const client = useTRPCClient();
  return useMutation({
    mutationFn: (input: { provider: AiProviderId; key: string }) =>
      client.ai.checkKey.mutate(input),
  });
}

/** Stores the key encrypted (the server checks it again first). */
export function useSaveAiKey() {
  const client = useTRPCClient();
  const refresh = useRefreshProviders();
  return useMutation({
    mutationFn: (input: { provider: AiProviderId; key: string }) => client.ai.saveKey.mutate(input),
    onSettled: refresh,
  });
}

export function useRemoveAiKey() {
  const client = useTRPCClient();
  const refresh = useRefreshProviders();
  return useMutation({
    mutationFn: (provider: AiProviderId) => client.ai.removeKey.mutate({ provider }),
    onSettled: refresh,
  });
}

export function useSetAiModel() {
  const client = useTRPCClient();
  const refresh = useRefreshProviders();
  return useMutation({
    mutationFn: (input: { provider: AiProviderId; model: string }) =>
      client.ai.setModel.mutate(input),
    onSettled: refresh,
  });
}