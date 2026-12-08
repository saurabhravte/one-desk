import { z } from "zod";

export const webhookProviderSchema = z.enum(["clerk", "corsair", "razorpay"]);
export type WebhookProvider = z.infer<typeof webhookProviderSchema>;

/** What the HTTP layer needs to answer the sender. */
export type WebhookOutcome =
  | { status: "processed"; eventType: string }
  | { status: "skipped"; reason: "duplicate" | "ignored-event"; eventType: string }
  | { status: "rejected"; reason: string };
