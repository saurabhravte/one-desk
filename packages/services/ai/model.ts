import { z } from "zod";

export const aiProviderSchema = z.enum(["openai", "gemini", "anthropic"]);
export type AiProviderId = z.infer<typeof aiProviderSchema>;

export const aiModelSchema = z.object({
  id: z.string(),
  label: z.string(),
  tier: z.enum(["standard", "large"]),
});

/** A saved key as people see it: never the key itself (SECURITY §5). */
export const aiKeyInfoSchema = z.object({
  last4: z.string(),
  model: z.string(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
});
export type AiKeyInfo = z.infer<typeof aiKeyInfoSchema>;

export const aiProviderInfoSchema = z.object({
  id: aiProviderSchema,
  displayName: z.string(),
  consoleUrl: z.url(),
  keyPrefix: z.string(),
  requiredPlan: z.enum(["free", "pro"]),
  /** Needs Pro and the person is on Free. */
  locked: z.boolean(),
  models: z.array(aiModelSchema),
  key: aiKeyInfoSchema.nullable(),
});

/**
 * Whether AI works for this person right now, and with what (T5.3b):
 * own key (no daily limit) → the app's key on Pro (daily limit) → not available.
 */
export const aiStatusSchema = z.object({
  plan: z.enum(["free", "pro"]),
  available: z.boolean(),
  source: z.enum(["own", "app"]).nullable(),
  provider: aiProviderSchema.nullable(),
  model: z.string().nullable(),
  /** Why not: "add_key" (add a key or upgrade), "not_configured" (Pro, no app key on this server). */
  reason: z.enum(["add_key", "not_configured"]).nullable(),
  /** Today's chat use of the app's key (only when it's the app's). */
  chat: z.object({ used: z.number().int(), limit: z.number().int() }).nullable(),
});
export type AiStatus = z.infer<typeof aiStatusSchema>;

export const providersOutputSchema = z.object({
  providers: z.array(aiProviderInfoSchema),
  status: aiStatusSchema,
});
export type ProvidersOutput = z.infer<typeof providersOutputSchema>;

/** A pasted key: printable characters only, no spaces, a sane length. */
const keySchema = z
  .string()
  .trim()
  .min(20, { message: "That key looks too short. Check you copied all of it." })
  .max(512, { message: "That key looks too long. Check you copied only the key." })
  .regex(/^[\x21-\x7e]+$/, { message: "Keys don't contain spaces or line breaks." });

export const checkKeyInputSchema = z.object({ provider: aiProviderSchema, key: keySchema });
export const saveKeyInputSchema = z.object({
  provider: aiProviderSchema,
  key: keySchema,
  model: z.string().max(100).optional(),
});
export const providerInputSchema = z.object({ provider: aiProviderSchema });
export const setModelInputSchema = z.object({
  provider: aiProviderSchema,
  model: z.string().min(1).max(100),
});
export const checkKeyOutputSchema = z.object({ ok: z.literal(true) });
export const removeKeyOutputSchema = z.object({ removed: z.boolean() });
