"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { RouterInputs, RouterOutputs } from "@repo/trpc/client";
import { useTRPC, useTRPCClient } from "~/trpc/client";

/**
 * The Phase 6 apps (T6.1–T6.7). Reads are ordinary queries, kept fresh for a minute;
 * writes are sent only after the page's confirm dialog and refresh what they changed.
 */
export const APP_STALE_MS = 60_000;

export type DriveFile = RouterOutputs["drive"]["list"]["items"][number];
export type Spreadsheet = RouterOutputs["sheets"]["list"]["items"][number];
export type DocItem = RouterOutputs["docs"]["list"]["items"][number];
export type SlackChannel = RouterOutputs["slack"]["channels"]["items"][number];
export type SlackMessage = RouterOutputs["slack"]["history"]["items"][number];
export type GithubItem = RouterOutputs["github"]["mine"]["items"][number];
export type JiraIssue = RouterOutputs["jira"]["mine"]["items"][number];

export function useAppendRow() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RouterInputs["sheets"]["appendRow"]) =>
      client.sheets.appendRow.mutate(input),
    onSettled: () => queryClient.invalidateQueries(trpc.sheets.read.pathFilter()),
  });
}

export function useCreateDoc() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RouterInputs["docs"]["create"]) => client.docs.create.mutate(input),
    onSettled: () => queryClient.invalidateQueries(trpc.docs.list.pathFilter()),
  });
}

export function useCreateMeet() {
  const client = useTRPCClient();
  return useMutation({ mutationFn: () => client.meet.create.mutate() });
}

export function useSlackPost() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RouterInputs["slack"]["post"]) => client.slack.post.mutate(input),
    onSettled: () => queryClient.invalidateQueries(trpc.slack.history.pathFilter()),
  });
}

export function useGithubCreateIssue() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RouterInputs["github"]["createIssue"]) =>
      client.github.createIssue.mutate(input),
    onSettled: () => queryClient.invalidateQueries(trpc.github.mine.pathFilter()),
  });
}

export function useJiraCreate() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RouterInputs["jira"]["create"]) => client.jira.create.mutate(input),
    onSettled: () => queryClient.invalidateQueries(trpc.jira.mine.pathFilter()),
  });
}

export function useJiraTransition() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RouterInputs["jira"]["transition"]) => client.jira.transition.mutate(input),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries(trpc.jira.mine.pathFilter()),
        queryClient.invalidateQueries(trpc.jira.transitions.pathFilter()),
      ]),
  });
}

/** Only real web links are opened from app data (never `javascript:` and the like). */
export function safeLink(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}
