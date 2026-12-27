import {
  aiKeyInfoSchema,
  checkKeyInputSchema,
  checkKeyOutputSchema,
  providerInputSchema,
  providersOutputSchema,
  removeKeyOutputSchema,
  saveKeyInputSchema,
  setModelInputSchema,
} from "@repo/services/ai/model";
import {
  actionInputSchema,
  actionOutputSchema,
  deleteSessionOutputSchema,
  editActionInputSchema,
  recentActionsOutputSchema,
  sendInputSchema,
  sendOutputSchema,
  sessionInputSchema,
  sessionOutputSchema,
  sessionsOutputSchema,
} from "@repo/services/ai/agent-model";
import type { AgentStreamEvent } from "@repo/services/ai/stream";
import { zodUndefinedModel } from "../../schema";
import { agentService, aiService } from "../../services";
import { protectedProcedure, rateLimitedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["AI"];
const getPath = generatePath("/ai");

/**
 * The person's own AI keys (T5.3) and whether AI works for them (T5.3b). Keys go in and
 * never come back out: answers carry the last four characters only. Checking and saving
 * a key reach the provider, so both share the per-person "sensitive" limit.
 *
 * The assistant (T5.5–T5.8): conversations, sending a message (the per-minute "ai"
 * limit; daily caps apply inside), and deciding on its previews. Approving runs an email
 * or event for real, so it shares the per-person "send" limit.
 */
export const aiRouter = router({
  providers: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/providers"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(providersOutputSchema)
    .query(({ ctx }) => aiService.providers(ctx.auth.userId)),

  /** Tries a key with the provider; nothing is stored. */
  checkKey: rateLimitedProcedure("sensitive")
    .meta({ openapi: { method: "POST", path: getPath("/keys/check"), tags: TAGS, protect: true } })
    .input(checkKeyInputSchema)
    .output(checkKeyOutputSchema)
    .mutation(({ ctx, input }) => aiService.checkKey(ctx.auth.userId, input.provider, input.key)),

  /** Checks the key again, then stores it encrypted (replacing any earlier one). */
  saveKey: rateLimitedProcedure("sensitive")
    .meta({ openapi: { method: "POST", path: getPath("/keys"), tags: TAGS, protect: true } })
    .input(saveKeyInputSchema)
    .output(aiKeyInfoSchema)
    .mutation(({ ctx, input }) => aiService.saveKey(ctx.auth.userId, input)),

  removeKey: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/keys/remove"), tags: TAGS, protect: true } })
    .input(providerInputSchema)
    .output(removeKeyOutputSchema)
    .mutation(({ ctx, input }) => aiService.removeKey(ctx.auth.userId, input.provider)),

  setModel: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/keys/model"), tags: TAGS, protect: true } })
    .input(setModelInputSchema)
    .output(aiKeyInfoSchema)
    .mutation(({ ctx, input }) => aiService.setModel(ctx.auth.userId, input.provider, input.model)),

  // ── the assistant ───────────────────────────────────────────────────────────

  sessions: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/sessions"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(sessionsOutputSchema)
    .query(({ ctx }) => agentService.sessions(ctx.auth.userId)),

  session: protectedProcedure
    .meta({
      openapi: { method: "GET", path: getPath("/sessions/{id}"), tags: TAGS, protect: true },
    })
    .input(sessionInputSchema)
    .output(sessionOutputSchema)
    .query(({ ctx, input }) => agentService.session(ctx.auth.userId, input.id)),

  deleteSession: protectedProcedure
    .meta({
      openapi: {
        method: "POST",
        path: getPath("/sessions/{id}/delete"),
        tags: TAGS,
        protect: true,
      },
    })
    .input(sessionInputSchema)
    .output(deleteSessionOutputSchema)
    .mutation(({ ctx, input }) => agentService.deleteSession(ctx.auth.userId, input.id)),

  /** Says something to the assistant; answers, questions and previews come back. */
  send: rateLimitedProcedure("ai")
    .meta({ openapi: { method: "POST", path: getPath("/messages"), tags: TAGS, protect: true } })
    .input(sendInputSchema)
    .output(sendOutputSchema)
    .mutation(({ ctx, input }) => agentService.send(ctx.auth.userId, input)),

  /**
   * Same as `send`, but the reply arrives word by word (T8.3): yields `reset` / `text`
   * events while the assistant writes, then `done` with the saved messages. Streamed over
   * the same HTTP request (httpBatchStreamLink), so nothing goes through NOTIFY.
   */
  sendStream: rateLimitedProcedure("ai")
    .input(sendInputSchema)
    .mutation(async function* ({ ctx, input }) {
      const events: AgentStreamEvent[] = [];
      let wake: (() => void) | null = null;
      let finished = false;
      let failure: unknown = null;
      let result: unknown = null;
      void agentService
        .send(ctx.auth.userId, input, new Date(), (event) => {
          events.push(event);
          wake?.();
        })
        .then((r) => {
          result = r;
        })
        .catch((error: unknown) => {
          failure = error;
        })
        .finally(() => {
          finished = true;
          wake?.();
        });
      for (; ;) {
        while (events.length > 0) yield events.shift()!;
        if (finished) break;
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        wake = null;
      }
      if (failure) throw failure;
      yield { type: "done" as const, ...sendOutputSchema.parse(result) };
    }),

  /** Approve a preview (after the confirmation dialog): runs exactly what it shows. */
  approveAction: rateLimitedProcedure("send")
    .meta({
      openapi: { method: "POST", path: getPath("/actions/approve"), tags: TAGS, protect: true },
    })
    .input(actionInputSchema)
    .output(actionOutputSchema)
    .mutation(({ ctx, input }) => agentService.approve(ctx.auth.userId, input.messageId)),

  denyAction: protectedProcedure
    .meta({
      openapi: { method: "POST", path: getPath("/actions/deny"), tags: TAGS, protect: true },
    })
    .input(actionInputSchema)
    .output(actionOutputSchema)
    .mutation(({ ctx, input }) => agentService.deny(ctx.auth.userId, input.messageId)),

  editAction: protectedProcedure
    .meta({
      openapi: { method: "POST", path: getPath("/actions/edit"), tags: TAGS, protect: true },
    })
    .input(editActionInputSchema)
    .output(actionOutputSchema)
    .mutation(({ ctx, input }) => agentService.edit(ctx.auth.userId, input)),

  /** What the assistant did lately, for the chat's History panel. */
  recentActions: protectedProcedure
    .meta({
      openapi: { method: "GET", path: getPath("/actions/recent"), tags: TAGS, protect: true },
    })
    .input(zodUndefinedModel)
    .output(recentActionsOutputSchema)
    .query(({ ctx }) => agentService.recentActions(ctx.auth.userId)),
});