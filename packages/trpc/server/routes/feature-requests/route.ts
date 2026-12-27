import {
  featureRequestSchema,
  requestCreateInputSchema,
  requestListInputSchema,
  requestListOutputSchema,
  requestStatusInputSchema,
  requestVoteInputSchema,
  requestVoteOutputSchema,
} from "@repo/services/feature-requests/model";
import { okSchema } from "@repo/services/user/model";
import { featureRequestsService } from "../../services";
import { adminProcedure, protectedProcedure, rateLimitedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Feature requests"];
const getPath = generatePath("/feature-requests");

/** Ideas and problems everyone can see and vote on (T7.3, T7.4). */
export const featureRequestsRouter = router({
  list: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/"), tags: TAGS, protect: true } })
    .input(requestListInputSchema)
    .output(requestListOutputSchema)
    .query(({ ctx, input }) => featureRequestsService.list(ctx.auth.userId, input)),
  create: rateLimitedProcedure("sensitive")
    .meta({ openapi: { method: "POST", path: getPath("/"), tags: TAGS, protect: true } })
    .input(requestCreateInputSchema)
    .output(featureRequestSchema)
    .mutation(({ ctx, input }) => featureRequestsService.create(ctx.auth.userId, input)),
  vote: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/vote"), tags: TAGS, protect: true } })
    .input(requestVoteInputSchema)
    .output(requestVoteOutputSchema)
    .mutation(({ ctx, input }) => featureRequestsService.vote(ctx.auth.userId, input.id, input.on)),
  /** Admins only. */
  setStatus: adminProcedure
    .meta({ openapi: { method: "POST", path: getPath("/status"), tags: TAGS, protect: true } })
    .input(requestStatusInputSchema)
    .output(okSchema)
    .mutation(({ input }) => featureRequestsService.setStatus(input.id, input.status)),
});
