"use client";

import { useAuth } from "@clerk/nextjs";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { RouterInputs, RouterOutputs } from "@repo/trpc/client";
import { useCallback } from "react";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { uploadAttachment } from "~/lib/upload";
import { useTRPC, useTRPCClient } from "~/trpc/client";

export type ComposeState = RouterOutputs["gmail"]["openDraft"];
export type ComposeFields = RouterInputs["gmail"]["send"];
export type Recipient = ComposeState["to"][number];
export type DraftSummary = RouterOutputs["gmail"]["drafts"]["items"][number];
export type SendResult = RouterOutputs["gmail"]["send"];

/** After the undo window, how long to wait before asking whether it went. */
export const SEND_CHECK_DELAY_MS = 2_500;

/** An empty form for a new message. */
export function blankCompose(): ComposeState {
  return {
    draftId: null,
    mode: "new",
    threading: null,
    to: [],
    cc: [],
    bcc: [],
    subject: "",
    body: "",
    attachments: [],
    leftOut: [],
  };
}

/** What the server wants from the form (attachments by id). */
export function toFields(state: ComposeState): ComposeFields {
  return {
    ...(state.draftId ? { draftId: state.draftId } : {}),
    mode: state.mode,
    threading: state.threading,
    to: state.to,
    cc: state.cc,
    bcc: state.bcc,
    subject: state.subject,
    body: state.body,
    attachmentIds: state.attachments.map((a) => a.id),
  };
}

/** Starts a reply, reply-all or forward (a mutation: forwarding copies attachments). */
export function useComposeContext() {
  const client = useTRPCClient();
  return useMutation({
    mutationFn: (input: RouterInputs["gmail"]["composeContext"]) =>
      client.gmail.composeContext.mutate(input),
  });
}

/** Opens a saved draft in the form (a mutation: its attachments are copied). */
export function useOpenDraft() {
  const client = useTRPCClient();
  return useMutation({
    mutationFn: (draftId: string) => client.gmail.openDraft.mutate({ draftId }),
  });
}

export function useDrafts() {
  const trpc = useTRPC();
  return useQuery({ ...trpc.gmail.drafts.queryOptions(), staleTime: 0 });
}

export function useSaveDraft() {
  const client = useTRPCClient();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (fields: ComposeFields) => client.gmail.saveDraft.mutate(fields),
    onSuccess: () => void queryClient.invalidateQueries(trpc.gmail.drafts.pathFilter()),
  });
}

export function useDiscardDraft() {
  const client = useTRPCClient();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { draftId: string | null; attachmentIds: string[] }) =>
      input.draftId
        ? client.gmail.discardDraft.mutate({
            draftId: input.draftId,
            attachmentIds: input.attachmentIds,
          })
        : input.attachmentIds.length
          ? client.gmail.removeUploads.mutate({ ids: input.attachmentIds })
          : Promise.resolve({ count: 0 }),
    onSuccess: () => void queryClient.invalidateQueries(trpc.gmail.drafts.pathFilter()),
  });
}

/** Removes one attachment from the form (and the server's waiting copy). */
export function useRemoveUpload() {
  const client = useTRPCClient();
  return useCallback(
    (id: string) => void client.gmail.removeUploads.mutate({ ids: [id] }).catch(() => undefined),
    [client],
  );
}

/** Uploads one file with the person's session token (D85). */
export function useUploadAttachment() {
  const { getToken } = useAuth();
  return useCallback((file: File) => uploadAttachment(file, () => getToken()), [getToken]);
}

export function useCreateLabel() {
  const client = useTRPCClient();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => client.gmail.createLabel.mutate({ name }),
    onSuccess: () => void queryClient.invalidateQueries(trpc.gmail.labels.pathFilter()),
  });
}

/**
 * Send with the undo window (T3.3, DESIGN §5 Compose): the server saves the draft and
 * holds it for `undoSeconds`. The toast's Undo cancels and reopens the draft; after
 * the window we check once whether it went and say so.
 */
export function useSendMail() {
  const client = useTRPCClient();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries(trpc.gmail.list.pathFilter());
    void queryClient.invalidateQueries(trpc.gmail.thread.pathFilter());
    void queryClient.invalidateQueries(trpc.gmail.drafts.pathFilter());
  }, [queryClient, trpc]);

  return useMutation({
    mutationFn: (fields: ComposeFields) => client.gmail.send.mutate(fields),
    onSuccess: (sent) => {
      let undone = false;
      const toastId =
        sent.undoSeconds > 0
          ? notify.undo(
              "Sending…",
              async () => {
                undone = true;
                notify.dismiss(toastId);
                try {
                  const { draftId } = await client.gmail.cancelSend.mutate({
                    actionId: sent.actionId,
                  });
                  notify.success("Not sent. Your message is back in the editor.");
                  void navigate({ to: "/compose", search: { draft: draftId } });
                } catch (error) {
                  notify.error(errorMessage(error, "Too late to undo. It's already on its way."));
                }
              },
              { durationMs: sent.undoSeconds * 1000 },
            )
          : undefined;

      window.setTimeout(
        () => {
          if (undone) return;
          void client.gmail.sendStatus
            .query({ actionId: sent.actionId })
            .then((status) => {
              if (status.status === "failed") {
                notify.error(status.message ?? "Gmail didn't send it. It's still in your drafts.");
              } else if (status.status === "done") {
                notify.success("Sent.");
              }
              refresh();
            })
            .catch(() => refresh());
        },
        sent.undoSeconds * 1000 + SEND_CHECK_DELAY_MS,
      );
    },
  });
}
