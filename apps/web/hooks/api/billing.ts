"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { RouterInputs, RouterOutputs } from "@repo/trpc/client";
import { useTRPC, useTRPCClient } from "~/trpc/client";

export type BillingOverview = RouterOutputs["billing"]["overview"];
export type CheckoutStart = RouterOutputs["billing"]["startCheckout"];
export type CheckoutResult = RouterInputs["billing"]["confirmCheckout"];

export function useStartCheckout() {
  const client = useTRPCClient();
  return useMutation({ mutationFn: () => client.billing.startCheckout.mutate() });
}

export function useConfirmCheckout() {
  const client = useTRPCClient();
  return useMutation({
    mutationFn: (input: CheckoutResult) => client.billing.confirmCheckout.mutate(input),
  });
}

export function useCancelPro() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => client.billing.cancel.mutate(),
    onSettled: () => queryClient.invalidateQueries(trpc.billing.overview.pathFilter()),
  });
}
