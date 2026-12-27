import { z } from "zod";

export const planSchema = z.enum(["free", "pro"]);

export const billingOverviewSchema = z.object({
  plan: planSchema,
  /** false when this server has no Razorpay keys (upgrading is then switched off). */
  configured: z.boolean(),
  plans: z.array(
    z.object({
      plan: planSchema,
      /** Smallest unit (paise). */
      price: z.number().int(),
      currency: z.string(),
      aiChatPerDay: z.number().int(),
      aiClassifyPerDay: z.number().int(),
      aiEmbedPerDay: z.number().int(),
    }),
  ),
  usageToday: z.object({
    chat: z.number().int(),
    classify: z.number().int(),
    embed: z.number().int(),
  }),
  subscription: z
    .object({
      status: z.string(),
      currentPeriodEnd: z.string().nullable(),
      cancelAtPeriodEnd: z.boolean(),
    })
    .nullable(),
  payments: z.array(
    z.object({
      id: z.uuid(),
      amount: z.number().int(),
      currency: z.string(),
      status: z.enum(["captured", "failed", "refunded"]),
      paidAt: z.string(),
    }),
  ),
});
export type BillingOverview = z.infer<typeof billingOverviewSchema>;

export const startCheckoutOutputSchema = z.object({
  subscriptionId: z.string(),
  /** Razorpay's public key id (safe to send to the browser). */
  keyId: z.string(),
  name: z.string(),
  description: z.string(),
  prefill: z.object({ email: z.string(), name: z.string() }),
});

export const confirmCheckoutInputSchema = z.object({
  paymentId: z.string().regex(/^pay_[A-Za-z0-9]{1,40}$/),
  subscriptionId: z.string().regex(/^sub_[A-Za-z0-9]{1,40}$/),
  signature: z.string().regex(/^[0-9a-f]{64}$/i),
});
export const confirmCheckoutOutputSchema = z.object({ status: z.enum(["activating", "active"]) });

export const cancelOutputSchema = z.object({ currentPeriodEnd: z.string().nullable() });
