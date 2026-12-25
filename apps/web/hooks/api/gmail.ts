"use client";

import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
import type { RouterOutputs } from "@repo/trpc/client";
import { useCallback } from "react";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { QUERY_TIMES } from "~/lib/query-client";
import type { RouterContext } from "~/router/context";
import { useTRPC, useTRPCClient } from "~/trpc/client";

export type ConversationPage = RouterOutputs["gmail"]["list"];
export type Conversation = ConversationPage["items"][number];
export type MailThread = RouterOutputs["gmail"]["thread"];
export type MailView =
  "inbox" | "unread" | "starred" | "urgent" | "important" | "sent" | "archive" | "trash";

type Trpc = RouterContext["trpc"];
type Pages = InfiniteData<ConversationPage, string | null | undefined>;

export const PAGE_SIZE = 50;
/** How often the list re-checks while the first import is still running. */
export const IMPORTING_POLL_MS = 5_000;

export function conversationsOptions(trpc: Trpc, view: MailView, label?: string) {
  return {
    ...trpc.gmail.list.infiniteQueryOptions(
      { view, limit: PAGE_SIZE, ...(label ? { label } : {}) },
      { getNextPageParam: (last: ConversationPage) => last.nextCursor ?? undefined },
    ),
    ...QUERY_TIMES.mailList,
    refetchInterval: (query: { state: { data: Pages | undefined } }) =>
      query.state.data?.pages[0]?.sync.importing ? IMPORTING_POLL_MS : false,
  };
}

export function useConversations(view: MailView, label?: string) {
  const trpc = useTRPC();
  return useInfiniteQuery(conversationsOptions(trpc, view, label));
}

export function threadOptions(trpc: Trpc, threadId: string) {
  return { ...trpc.gmail.thread.queryOptions({ threadId }), ...QUERY_TIMES.mailThread };
}

export function useThread(threadId: string) {
  const trpc = useTRPC();
  return useQuery(threadOptions(trpc, threadId));
}

/** Warms the thread cache on hover / keyboard focus so opening it is instant (T3.5). */
export function usePrefetchThread() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useCallback(
    (threadId: string) => void queryClient.prefetchQuery(threadOptions(trpc, threadId)),
    [queryClient, trpc],
  );
}

export function useLabels() {
  const trpc = useTRPC();
  return useQuery({ ...trpc.gmail.labels.queryOptions(), ...QUERY_TIMES.mailLabels });
}

/** Brings the inbox up to date when it opens (the server throttles to once a minute). */
export function useSyncMail() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => client.gmail.sync.mutate(),
    onSuccess: (result) => {
      if (result.changed > 0 || result.importStarted) {
        void queryClient.invalidateQueries(trpc.gmail.list.pathFilter());
        void queryClient.invalidateQueries(trpc.dashboard.summary.pathFilter());
      }
    },
  });
}

// ── actions on conversations ─────────────────────────────────────────────────

export type MailAction =
  | { kind: "archive" }
  | { kind: "unarchive" }
  | { kind: "read"; read: boolean; auto?: boolean }
  | { kind: "star"; starred: boolean }
  | { kind: "trash" }
  | { kind: "restore" }
  | { kind: "label"; labelId: string; on: boolean };

/** What each action does to a row in each view: changed, or gone from that view. */
function applyToList(view: MailView, action: MailAction, c: Conversation): Conversation | null {
  switch (action.kind) {
    case "archive":
      return view === "inbox" || view === "unread" || view === "urgent" || view === "important"
        ? null
        : { ...c, labelIds: c.labelIds.filter((l) => l !== "INBOX") };
    case "unarchive":
      return view === "archive" ? null : { ...c, labelIds: [...new Set([...c.labelIds, "INBOX"])] };
    case "trash":
      return view === "trash" ? c : null;
    case "restore":
      return view === "trash" ? null : c;
    case "read":
      return view === "unread" && action.read ? null : { ...c, isUnread: !action.read };
    case "star":
      return view === "starred" && !action.starred ? null : { ...c, isStarred: action.starred };
    case "label":
      return {
        ...c,
        labelIds: action.on
          ? [...new Set([...c.labelIds, action.labelId])]
          : c.labelIds.filter((l) => l !== action.labelId),
      };
  }
}

/** The action that undoes another (Undo toast). Auto mark-read has none. */
export function inverseOf(action: MailAction): MailAction | null {
  switch (action.kind) {
    case "archive":
      return { kind: "unarchive" };
    case "unarchive":
      return { kind: "archive" };
    case "trash":
      return { kind: "restore" };
    case "restore":
      return { kind: "trash" };
    case "read":
      return action.auto ? null : { kind: "read", read: !action.read };
    case "star":
      return { kind: "star", starred: !action.starred };
    case "label":
      return { kind: "label", labelId: action.labelId, on: !action.on };
  }
}

/** Toast words, in the past tense, for 1 or n conversations. */
export function actionMessage(action: MailAction, count: number): string {
  const what = count === 1 ? "Conversation" : `${count} conversations`;
  switch (action.kind) {
    case "archive":
      return `${what} archived.`;
    case "unarchive":
      return `${what} moved to the inbox.`;
    case "trash":
      return `${what} moved to trash.`;
    case "restore":
      return `${what} restored.`;
    case "read":
      return `${what} marked as ${action.read ? "read" : "unread"}.`;
    case "star":
      return action.starred ? `${what} starred.` : `Star removed.`;
    case "label":
      return action.on ? "Label added." : "Label removed.";
  }
}

function send(client: ReturnType<typeof useTRPCClient>, action: MailAction, threadIds: string[]) {
  const g = client.gmail;
  switch (action.kind) {
    case "archive":
      return g.archive.mutate({ threadIds });
    case "unarchive":
      return g.unarchive.mutate({ threadIds });
    case "trash":
      return g.trash.mutate({ threadIds });
    case "restore":
      return g.restore.mutate({ threadIds });
    case "read":
      return g.markRead.mutate({ threadIds, read: action.read, auto: action.auto ?? false });
    case "star":
      return g.star.mutate({ threadIds, starred: action.starred });
    case "label":
      return g.setLabel.mutate({ threadIds, labelId: action.labelId, on: action.on });
  }
}

/** Changes every cached list (all views) and open thread at once; returns how to undo it. */
function optimistic(queryClient: QueryClient, trpc: Trpc, action: MailAction, threadIds: string[]) {
  const ids = new Set(threadIds);
  const listKey = trpc.gmail.list.pathKey();
  const before = queryClient.getQueriesData<Pages>({ queryKey: listKey });
  for (const [key, data] of before) {
    if (!data) continue;
    const view = ((key[1] as { input?: { view?: MailView } } | undefined)?.input?.view ??
      "inbox") as MailView;
    queryClient.setQueryData<Pages>(key, {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        items: page.items.flatMap((c) => {
          if (!ids.has(c.threadId)) return [c];
          const next = applyToList(view, action, c);
          return next ? [next] : [];
        }),
      })),
    });
  }
  const threads = threadIds.map((threadId) => {
    const key = trpc.gmail.thread.queryOptions({ threadId }).queryKey;
    const data = queryClient.getQueryData<MailThread>(key);
    if (data) queryClient.setQueryData<MailThread>(key, applyToThread(action, data));
    return [key, data] as const;
  });
  return () => {
    for (const [key, data] of before) queryClient.setQueryData(key, data);
    for (const [key, data] of threads) if (data) queryClient.setQueryData(key, data);
  };
}

function applyToThread(action: MailAction, t: MailThread): MailThread {
  switch (action.kind) {
    case "archive":
      return { ...t, isArchived: true };
    case "unarchive":
      return { ...t, isArchived: false };
    case "trash":
      return { ...t, isTrashed: true };
    case "restore":
      return { ...t, isTrashed: false };
    case "read":
      return { ...t, isUnread: !action.read };
    case "star":
      return { ...t, isStarred: action.starred };
    case "label":
      return {
        ...t,
        labelIds: action.on
          ? [...new Set([...t.labelIds, action.labelId])]
          : t.labelIds.filter((l) => l !== action.labelId),
      };
  }
}

/**
 * One hook for every quick action (T3.7): the list and thread change at once, Gmail is
 * asked, failures roll back with a plain message, and success offers Undo.
 */
export function useMailAction() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: ({
      action,
      threadIds,
    }: {
      action: MailAction;
      threadIds: string[];
      quiet?: boolean;
    }) => send(client, action, threadIds),
    onMutate: async ({ action, threadIds }) => {
      await queryClient.cancelQueries(trpc.gmail.list.pathFilter());
      return { rollback: optimistic(queryClient, trpc, action, threadIds) };
    },
    onError: (error, { quiet }, context) => {
      context?.rollback();
      if (!quiet) notify.error(errorMessage(error, "Gmail didn't accept that change. Try again."));
    },
    onSuccess: (_result, { action, threadIds, quiet }) => {
      if (quiet) return;
      const inverse = inverseOf(action);
      const message = actionMessage(action, threadIds.length);
      if (inverse) {
        notify.undo(message, () => mutation.mutate({ action: inverse, threadIds, quiet: true }));
      } else {
        notify.success(message);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries(trpc.gmail.list.pathFilter());
      void queryClient.invalidateQueries(trpc.dashboard.summary.pathFilter());
    },
  });

  return useCallback(
    (action: MailAction, threadIds: string[], options: { quiet?: boolean } = {}) =>
      mutation.mutate({ action, threadIds, quiet: options.quiet ?? false }),
    [mutation],
  );
}

// ── priority (T5.2) ──────────────────────────────────────────────────────────

export type PriorityLevel = NonNullable<MailThread["priority"]>;

const PRIORITY_WORD: Record<PriorityLevel, string> = {
  urgent: "urgent",
  important: "important",
  normal: "normal",
  low: "low priority",
};

/** Your own priority for a conversation; the assistant won't change it afterwards. */
export function useSetPriority() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { threadId: string; level: PriorityLevel }) =>
      client.gmail.setPriority.mutate(input),
    onMutate: async ({ threadId, level }) => {
      const key = trpc.gmail.thread.queryOptions({ threadId }).queryKey;
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<MailThread>(key);
      if (before) queryClient.setQueryData<MailThread>(key, { ...before, priority: level });
      return { key, before };
    },
    onError: (error, _input, context) => {
      if (context?.before) queryClient.setQueryData(context.key, context.before);
      notify.error(errorMessage(error, "We couldn't change the priority. Try again."));
    },
    onSuccess: ({ level }) => notify.success(`Marked as ${PRIORITY_WORD[level]}.`),
    onSettled: () => {
      void queryClient.invalidateQueries(trpc.gmail.list.pathFilter());
      void queryClient.invalidateQueries(trpc.dashboard.summary.pathFilter());
    },
  });
}