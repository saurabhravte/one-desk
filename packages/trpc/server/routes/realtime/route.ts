import { REALTIME_TOPICS, getRealtime, type RealtimeTopic } from "@repo/services/realtime";
import { z } from "zod";
import { zodUndefinedModel } from "../../schema";
import { syncService } from "../../services";
import { protectedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Realtime"];
const getPath = generatePath("/realtime");

/**
 * Live updates (T8.3, D12): the browser keeps one stream open and refetches what a
 * message names. Messages say only which kind of thing changed. The stream ends when
 * the session token expires; the browser reconnects with a new one (SECURITY §8b).
 */
export const realtimeRouter = router({
  events: protectedProcedure.subscription(async function* ({ ctx, signal }) {
    const queue: RealtimeTopic[] = [];
    let wake: (() => void) | null = null;
    const stop = getRealtime().subscribe(ctx.auth.userId, (topic) => {
      if (!queue.includes(topic)) queue.push(topic);
      wake?.();
    });
    // expiresAt is in milliseconds; setTimeout can't wait longer than ~24 days.
    const expiresIn = Math.min(Math.max(0, ctx.auth.expiresAt - Date.now()), 2 ** 31 - 1);
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      wake?.();
    }, expiresIn);
    signal?.addEventListener("abort", () => wake?.());
    try {
      while (!signal?.aborted && !expired) {
        const topic = queue.shift();
        if (topic) {
          yield { topic };
          continue;
        }
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        wake = null;
      }
    } finally {
      clearTimeout(timer);
      stop();
    }
  }),

  /** The app opened or the stream came back: catch up on what push missed (T8.4). */
  reconcile: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/reconcile"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(z.object({ queued: z.boolean() }))
    .mutation(({ ctx }) => syncService.reconcile(ctx.auth.userId)),
});

export { REALTIME_TOPICS };
