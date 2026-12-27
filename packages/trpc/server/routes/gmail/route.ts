import {
  actionResultSchema,
  cancelSendOutputSchema,
  composeContextInputSchema,
  composeInputSchema,
  composeStateSchema,
  createLabelInputSchema,
  deleteDraftInputSchema,
  draftInputSchema,
  draftsOutputSchema,
  labelInputSchema,
  labelSchema,
  listInputSchema,
  listOutputSchema,
  markReadInputSchema,
  saveDraftOutputSchema,
  sendActionInputSchema,
  sendOutputSchema,
  sendStatusSchema,
  starInputSchema,
  syncOutputSchema,
  threadInputSchema,
  threadSchema,
  threadsInputSchema,
  setPriorityInputSchema,
  setPriorityOutputSchema,
} from "@repo/services/gmail/model";
import { z } from "zod";
import { zodUndefinedModel } from "../../schema";
import { composeService, gmailService, priorityService } from "../../services";
import { protectedProcedure, rateLimitedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Gmail"];
const getPath = generatePath("/gmail");

/**
 * Gmail (T3.2 read + quick actions + writing, T3.3 undo-send). Every action works on
 * whole conversations by Gmail thread id, scoped to the signed-in person by the
 * service (and RLS). Sending always goes through the undo window (send → cancelSend).
 */
export const gmailRouter = router({
  list: protectedProcedure
    .meta({
      openapi: { method: "GET", path: getPath("/conversations"), tags: TAGS, protect: true },
    })
    .input(listInputSchema)
    .output(listOutputSchema)
    .query(({ ctx, input }) => gmailService.list(ctx.auth.userId, input)),

  thread: protectedProcedure
    .meta({
      openapi: { method: "GET", path: getPath("/threads/{threadId}"), tags: TAGS, protect: true },
    })
    .input(threadInputSchema)
    .output(threadSchema)
    .query(({ ctx, input }) => gmailService.thread(ctx.auth.userId, input.threadId)),

  labels: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/labels"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(z.array(labelSchema))
    .query(({ ctx }) => gmailService.labels(ctx.auth.userId)),

  /** Brings the inbox up to date (throttled server-side to once a minute). */
  sync: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/sync"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(syncOutputSchema)
    .mutation(({ ctx }) => gmailService.sync(ctx.auth.userId)),

  archive: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/archive"), tags: TAGS, protect: true } })
    .input(threadsInputSchema)
    .output(actionResultSchema)
    .mutation(({ ctx, input }) => gmailService.archive(ctx.auth.userId, input.threadIds)),

  unarchive: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/unarchive"), tags: TAGS, protect: true } })
    .input(threadsInputSchema)
    .output(actionResultSchema)
    .mutation(({ ctx, input }) => gmailService.unarchive(ctx.auth.userId, input.threadIds)),

  markRead: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/read"), tags: TAGS, protect: true } })
    .input(markReadInputSchema)
    .output(actionResultSchema)
    .mutation(({ ctx, input }) =>
      gmailService.markRead(ctx.auth.userId, input.threadIds, input.read, input.auto),
    ),

  /** Your own priority for a conversation; the assistant never overrides it (T5.2). */
  setPriority: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/priority"), tags: TAGS, protect: true } })
    .input(setPriorityInputSchema)
    .output(setPriorityOutputSchema)
    .mutation(({ ctx, input }) =>
      priorityService.setPriority(ctx.auth.userId, input.threadId, input.level),
    ),

  star: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/star"), tags: TAGS, protect: true } })
    .input(starInputSchema)
    .output(actionResultSchema)
    .mutation(({ ctx, input }) =>
      gmailService.star(ctx.auth.userId, input.threadIds, input.starred),
    ),

  setLabel: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/label"), tags: TAGS, protect: true } })
    .input(labelInputSchema)
    .output(actionResultSchema)
    .mutation(({ ctx, input }) =>
      gmailService.setLabel(ctx.auth.userId, input.threadIds, input.labelId, input.on),
    ),

  trash: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/trash"), tags: TAGS, protect: true } })
    .input(threadsInputSchema)
    .output(actionResultSchema)
    .mutation(({ ctx, input }) => gmailService.trash(ctx.auth.userId, input.threadIds)),

  restore: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/restore"), tags: TAGS, protect: true } })
    .input(threadsInputSchema)
    .output(actionResultSchema)
    .mutation(({ ctx, input }) => gmailService.restore(ctx.auth.userId, input.threadIds)),

  createLabel: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/labels"), tags: TAGS, protect: true } })
    .input(createLabelInputSchema)
    .output(labelSchema)
    .mutation(({ ctx, input }) => gmailService.createLabel(ctx.auth.userId, input.name)),

  // ── writing ──────────────────────────────────────────────────────────────────

  /** The form for a reply, reply-all or forward. A mutation: forwarding copies attachments. */
  composeContext: protectedProcedure
    .meta({
      openapi: { method: "POST", path: getPath("/compose/context"), tags: TAGS, protect: true },
    })
    .input(composeContextInputSchema)
    .output(composeStateSchema)
    .mutation(({ ctx, input }) =>
      composeService.context(ctx.auth.userId, input.mode, input.messageId),
    ),

  saveDraft: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/drafts"), tags: TAGS, protect: true } })
    .input(composeInputSchema)
    .output(saveDraftOutputSchema)
    .mutation(({ ctx, input }) => composeService.saveDraft(ctx.auth.userId, input)),

  drafts: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/drafts"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(draftsOutputSchema)
    .query(({ ctx }) => composeService.drafts(ctx.auth.userId)),

  /** A saved draft back in the form. A mutation: its attachments are copied into uploads. */
  openDraft: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: getPath("/drafts/{draftId}/open"),
        tags: TAGS,
        protect: true,
      },
    })
    .input(draftInputSchema)
    .output(composeStateSchema)
    .mutation(({ ctx, input }) => composeService.draft(ctx.auth.userId, input.draftId)),

  discardDraft: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: getPath("/drafts/{draftId}/discard"),
        tags: TAGS,
        protect: true,
      },
    })
    .input(deleteDraftInputSchema)
    .output(actionResultSchema)
    .mutation(async ({ ctx, input }) => {
      await composeService.deleteDraft(ctx.auth.userId, input.draftId, input.attachmentIds);
      return { count: 1 };
    }),

  /** Removes attachments taken out of the form before the draft was saved. */
  removeUploads: protectedProcedure
    .meta({
      openapi: { method: "POST", path: getPath("/uploads/remove"), tags: TAGS, protect: true },
    })
    .input(z.object({ ids: z.array(z.uuid()).min(1).max(20) }))
    .output(actionResultSchema)
    .mutation(async ({ ctx, input }) => {
      await composeService.removeUploads(ctx.auth.userId, input.ids);
      return { count: input.ids.length };
    }),

  /** Saves the draft and sends it when the person's undo window ends (T3.3). */
  send: rateLimitedProcedure("send")
    .meta({ openapi: { method: "POST", path: getPath("/send"), tags: TAGS, protect: true } })
    .input(composeInputSchema)
    .output(sendOutputSchema)
    .mutation(({ ctx, input }) => composeService.send(ctx.auth.userId, input)),

  cancelSend: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: getPath("/send/{actionId}/undo"),
        tags: TAGS,
        protect: true,
      },
    })
    .input(sendActionInputSchema)
    .output(cancelSendOutputSchema)
    .mutation(({ ctx, input }) => composeService.cancelSend(ctx.auth.userId, input.actionId)),

  sendStatus: protectedProcedure
    .meta({
      openapi: { method: "GET", path: getPath("/send/{actionId}"), tags: TAGS, protect: true },
    })
    .input(sendActionInputSchema)
    .output(sendStatusSchema)
    .query(({ ctx, input }) => composeService.sendStatus(ctx.auth.userId, input.actionId)),
});
