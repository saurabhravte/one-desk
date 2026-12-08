import { z } from "zod";

/** Public profile of the signed-in user. Platform-agnostic (web + future mobile). */
export const userProfileSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  imageUrl: z.url().nullable(),
  plan: z.enum(["free", "pro"]),
  role: z.enum(["user", "admin"]),
});
export type UserProfile = z.infer<typeof userProfileSchema>;

/** The exact words the person types to confirm (DESIGN §11: name the thing). */
export const DELETE_ACCOUNT_CONFIRMATION = "Delete my account";

export const deleteAccountInputSchema = z.object({
  confirmation: z.literal(DELETE_ACCOUNT_CONFIRMATION),
});
export type DeleteAccountInput = z.infer<typeof deleteAccountInputSchema>;

export const okSchema = z.object({ ok: z.literal(true) });
