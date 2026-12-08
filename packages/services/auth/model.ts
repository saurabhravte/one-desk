import { z } from "zod";
import { userProfileSchema } from "../user/model";

export const authMeSchema = z.object({
  user: userProfileSchema,
  sessionId: z.string(),
});
export type AuthMe = z.infer<typeof authMeSchema>;

export const authSessionSchema = z.object({
  id: z.string(),
  isCurrent: z.boolean(),
  lastActiveAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  device: z.object({
    browser: z.string().nullable(),
    deviceType: z.string().nullable(),
    isMobile: z.boolean(),
    city: z.string().nullable(),
    country: z.string().nullable(),
  }),
});
export type AuthSession = z.infer<typeof authSessionSchema>;

export const revokeSessionInputSchema = z.object({
  sessionId: z.string().regex(/^sess_[A-Za-z0-9]+$/, "That doesn't look like a session id."),
});
export type RevokeSessionInput = z.infer<typeof revokeSessionInputSchema>;
