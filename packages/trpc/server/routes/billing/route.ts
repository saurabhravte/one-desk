import {
  billingOverviewSchema,
  cancelOutputSchema,
  confirmCheckoutInputSchema,
  confirmCheckoutOutputSchema,
  startCheckoutOutputSchema,
} from "@repo/services/billing/model";
import { zodUndefinedModel } from "../../schema";
import { billingService } from "../../services";
import { protectedProcedure, rateLimitedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const TAGS = ["Billing"];
const getPath = generatePath("/billing");

/**
 * Plan, usage and payments; Upgrade via Razorpay Checkout (T7.5b, D22). The plan itself
 * changes only from verified webhooks (POST /webhooks/razorpay in apps/api).
 */
export const billingRouter = router({
  overview: protectedProcedure
    .meta({ openapi: { method: "GET", path: getPath("/"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(billingOverviewSchema)
    .query(({ ctx }) => billingService.overview(ctx.auth.userId)),
  startCheckout: rateLimitedProcedure("sensitive")
    .meta({ openapi: { method: "POST", path: getPath("/checkout"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(startCheckoutOutputSchema)
    .mutation(({ ctx }) => billingService.startCheckout(ctx.auth.userId)),
  confirmCheckout: rateLimitedProcedure("sensitive")
    .meta({
      openapi: { method: "POST", path: getPath("/checkout/confirm"), tags: TAGS, protect: true },
    })
    .input(confirmCheckoutInputSchema)
    .output(confirmCheckoutOutputSchema)
    .mutation(({ ctx, input }) => billingService.confirmCheckout(ctx.auth.userId, input)),
  cancel: rateLimitedProcedure("sensitive")
    .meta({ openapi: { method: "POST", path: getPath("/cancel"), tags: TAGS, protect: true } })
    .input(zodUndefinedModel)
    .output(cancelOutputSchema)
    .mutation(({ ctx }) => billingService.cancel(ctx.auth.userId)),
});
