"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { RouterInputs, RouterOutputs } from "@repo/trpc/client";
import { useTRPC, useTRPCClient } from "~/trpc/client";

export type RequestList = RouterOutputs["featureRequests"]["list"];
export type FeatureRequest = RequestList["items"][number];
export type RequestStatus = FeatureRequest["status"];

/** Sends a request; it appears at once (optimistic) and is replaced by the saved one. */
export function useCreateRequest() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  const filter = trpc.featureRequests.list.pathFilter();
  return useMutation({
    mutationFn: (input: RouterInputs["featureRequests"]["create"]) =>
      client.featureRequests.create.mutate(input),
    onMutate: async (input) => {
      await queryClient.cancelQueries(filter);
      const before = queryClient.getQueriesData<RequestList>(filter);
      const draft: FeatureRequest = {
        id: `pending-${Date.now()}`,
        title: input.title,
        details: input.details ?? "",
        type: input.type ?? "feature",
        status: "open",
        votes: 0,
        author: "You",
        mine: true,
        voted: false,
        createdAt: new Date().toISOString(),
      };
      queryClient.setQueriesData<RequestList>(filter, (list) =>
        list ? { ...list, items: [draft, ...list.items] } : list,
      );
      return { before };
    },
    onError: (_e, _i, context) => {
      for (const [key, data] of context?.before ?? []) queryClient.setQueryData(key, data);
    },
    onSettled: () => queryClient.invalidateQueries(filter),
  });
}

/** Votes count at once; the server's count replaces the guess. */
export function useVote() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  const filter = trpc.featureRequests.list.pathFilter();
  const patch = (id: string, change: (r: FeatureRequest) => FeatureRequest) =>
    queryClient.setQueriesData<RequestList>(filter, (list) =>
      list ? { ...list, items: list.items.map((r) => (r.id === id ? change(r) : r)) } : list,
    );
  return useMutation({
    mutationFn: (input: { id: string; on: boolean }) => client.featureRequests.vote.mutate(input),
    onMutate: async ({ id, on }) => {
      await queryClient.cancelQueries(filter);
      const before = queryClient.getQueriesData<RequestList>(filter);
      patch(id, (r) =>
        r.voted === on ? r : { ...r, voted: on, votes: Math.max(0, r.votes + (on ? 1 : -1)) },
      );
      return { before };
    },
    onError: (_e, _i, context) => {
      for (const [key, data] of context?.before ?? []) queryClient.setQueryData(key, data);
    },
    onSuccess: ({ votes, voted }, { id }) => patch(id, (r) => ({ ...r, votes, voted })),
  });
}

export function useSetRequestStatus() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; status: RequestStatus }) =>
      client.featureRequests.setStatus.mutate(input),
    onSettled: () => queryClient.invalidateQueries(trpc.featureRequests.list.pathFilter()),
  });
}
