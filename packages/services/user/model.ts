import { z } from "zod";
import { isValidTimeZone } from "../utils/dates";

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

/** The browser's IANA time zone (e.g. "Asia/Kolkata"), reported once per session. */
export const syncTimeZoneInputSchema = z.object({
  timeZone: z.string().min(1).max(64).refine(isValidTimeZone, { message: "Unknown time zone." }),
});
export type SyncTimeZoneInput = z.infer<typeof syncTimeZoneInputSchema>;

export const syncTimeZoneOutputSchema = z.object({
  timeZone: z.string(),
  /** false when the stored zone was already this one. */
  changed: z.boolean(),
});
export type SyncTimeZoneOutput = z.infer<typeof syncTimeZoneOutputSchema>;
