import {
  connectLinkSchema,
  createConnectLinkInputSchema,
  disconnectInputSchema,
  finishConnectSchema,
  integrationsOverviewSchema,
} from "@repo/services/integrations/model";
import { okSchema } from "@repo/services/user/model";
import { zodUndefinedModel } from "../../schema";
import { integrationsService } from "../../services";
import { protectedProcedure, rateLimitedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Integrations"];
const getPath = generatePath("/integrations");

export const integrationsRouter = router({
  /** Every app with its connection status (checked against Corsair). */
  list: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath(""), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(integrationsOverviewSchema)
    .query(({ ctx }) => integrationsService.overview(ctx.auth.userId)),

  /** A Corsair Hub link to connect an app; `returnTo` must be inside the app (allowlist). */
  createConnectLink: rateLimitedProcedure("sensitive")
    .meta({ openapi: { method: "POST", path: getPath("/connect"), tags: TAGS, protect: true } })
    .input(createConnectLinkInputSchema)
    .output(connectLinkSchema)
    .mutation(({ ctx, input }) =>
      integrationsService.createConnectLink(ctx.auth.userId, input.provider, input.returnTo),
    ),

  /** Called by the return page after the Hub: settles the status, returns where to go. */
  finishConnect: protectedProcedure
    .meta({ openapi: { method: "POST", path: getPath("/finish"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(finishConnectSchema)
    .mutation(({ ctx }) => integrationsService.finishConnect(ctx.auth.userId)),

  /** Removes OneDesk's access to an app. */
  disconnect: rateLimitedProcedure("sensitive")
    .meta({ openapi: { method: "POST", path: getPath("/disconnect"), tags: TAGS, protect: true } })
    .input(disconnectInputSchema)
    .output(okSchema)
    .mutation(async ({ ctx, input }) => {
      await integrationsService.disconnect(ctx.auth.userId, input.provider);
      return { ok: true as const };
    }),
});
