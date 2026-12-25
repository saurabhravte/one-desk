"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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

// ── the assistant (T5.7, T5.8) ────────────────────────────────────────────────

export type AgentSession = RouterOutputs["ai"]["session"];
export type AgentMessage = AgentSession["messages"][number];
export type AgentAction = NonNullable<AgentMessage["action"]>;
export type AgentSessions = RouterOutputs["ai"]["sessions"];

const ASSISTANT_TIMES = { staleTime: 30_000, gcTime: 10 * 60_000 } as const;

export function sessionsOptions(trpc: RouterContext["trpc"]) {
  return { ...trpc.ai.sessions.queryOptions(), ...ASSISTANT_TIMES };
}

export function sessionOptions(trpc: RouterContext["trpc"], id: string) {
  return { ...trpc.ai.session.queryOptions({ id }), ...ASSISTANT_TIMES };
}

export function useSessions() {
  const trpc = useTRPC();
  return useQuery(sessionsOptions(trpc));
}

export function useSession(id: string | null) {
  const trpc = useTRPC();
  return useQuery({
    ...sessionOptions(trpc, id ?? "00000000-0000-4000-8000-000000000000"),
    enabled: id !== null,
  });
}

export function useRecentActions() {
  const trpc = useTRPC();
  return useQuery({ ...trpc.ai.recentActions.queryOptions(), ...ASSISTANT_TIMES });
}

/** Puts the server's new messages into the cached conversation, and refreshes the list. */
function useMergeMessages() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return (sessionId: string, messages: AgentMessage[]) => {
    const key = sessionOptions(trpc, sessionId).queryKey;
    const current = queryClient.getQueryData<AgentSession>(key);
    if (current) {
      const byId = new Map(current.messages.map((m) => [m.id, m]));
      for (const m of messages) byId.set(m.id, m);
      queryClient.setQueryData<AgentSession>(key, {
        ...current,
        messages: [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      });
    }
    void queryClient.invalidateQueries({ queryKey: key });
    void queryClient.invalidateQueries({ queryKey: sessionsOptions(trpc).queryKey });
  };
}

/** Sends a message; answers, questions and previews come back in one reply. */
export function useSendMessage() {
  const client = useTRPCClient();
  const merge = useMergeMessages();
  return useMutation({
    mutationFn: (input: { sessionId?: string; text: string }) => client.ai.send.mutate(input),
    onSuccess: (out) => merge(out.sessionId, out.messages),
  });
}

/** Approve (after confirming), cancel, or change a preview. */
export function useActionDecision(sessionId: string) {
  const client = useTRPCClient();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const merge = useMergeMessages();
  const after = ({ message }: { message: AgentMessage }) => {
    merge(sessionId, [message]);
    if (message.actionStatus === "done") {
      void queryClient.invalidateQueries({
        queryKey: trpc.ai.recentActions.queryOptions().queryKey,
      });
      void queryClient.invalidateQueries(trpc.dashboard.summary.pathFilter());
      void queryClient.invalidateQueries(trpc.calendar.range.pathFilter());
      void queryClient.invalidateQueries(trpc.gmail.list.pathFilter());
    }
  };
  return {
    approve: useMutation({
      mutationFn: (messageId: string) => client.ai.approveAction.mutate({ messageId }),
      onSuccess: after,
    }),
    deny: useMutation({
      mutationFn: (messageId: string) => client.ai.denyAction.mutate({ messageId }),
      onSuccess: after,
    }),
    edit: useMutation({
      mutationFn: (input: Parameters<typeof client.ai.editAction.mutate>[0]) =>
        client.ai.editAction.mutate(input),
      onSuccess: after,
    }),
  };
}

export function useDeleteSession() {
  const client = useTRPCClient();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => client.ai.deleteSession.mutate({ id }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsOptions(trpc).queryKey }),
  });
}