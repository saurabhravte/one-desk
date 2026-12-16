import {
  actionResultSchema,
  labelInputSchema,
  labelSchema,
  listInputSchema,
  listOutputSchema,
  markReadInputSchema,
  starInputSchema,
  syncOutputSchema,
  threadInputSchema,
  threadSchema,
  threadsInputSchema,
} from "@repo/services/gmail/model";
import { z } from "zod";
import { zodUndefinedModel } from "../../schema";
import { gmailService } from "../../services";
import { protectedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Gmail"];
const getPath = generatePath("/gmail");

/**
 * Gmail (T3.2 read + quick actions). Every action works on whole conversations by
 * Gmail thread id, scoped to the signed-in person by the service (and RLS).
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
});