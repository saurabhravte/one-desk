import { z } from "zod";

export const requestTypeSchema = z.enum(["feature", "improvement", "bug"]);
export const requestStatusSchema = z.enum(["open", "planned", "in_progress", "done", "declined"]);

export const featureRequestSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  details: z.string(),
  type: requestTypeSchema,
  status: requestStatusSchema,
  votes: z.number().int(),
  /** "You", the author's short name, or "Former user" (T7.4). */
  author: z.string(),
  mine: z.boolean(),
  voted: z.boolean(),
  createdAt: z.string(),
});
export type FeatureRequest = z.infer<typeof featureRequestSchema>;

export const requestListInputSchema = z.object({
  sort: z.enum(["top", "new"]).default("top"),
  status: requestStatusSchema.optional(),
  limit: z.number().int().min(1).max(100).default(50),
});
export const requestListOutputSchema = z.object({
  items: z.array(featureRequestSchema),
  hasMore: z.boolean(),
});

export const requestCreateInputSchema = z.object({
  title: z
    .string()
    .trim()
    .refine((s) => s.length >= 3, { message: "Write a few words as the title." })
    .refine((s) => s.length <= 120, { message: "Keep the title under 120 characters." }),
  details: z
    .string()
    .trim()
    .refine((s) => s.length <= 2000, { message: "Keep the details under 2,000 characters." })
    .default(""),
  type: requestTypeSchema.default("feature"),
});
export type RequestCreateInput = z.infer<typeof requestCreateInputSchema>;

export const requestVoteInputSchema = z.object({ id: z.uuid(), on: z.boolean() });
export const requestVoteOutputSchema = z.object({ votes: z.number().int(), voted: z.boolean() });

export const requestStatusInputSchema = z.object({ id: z.uuid(), status: requestStatusSchema });
