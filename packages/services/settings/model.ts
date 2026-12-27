import { z } from "zod";
import { isValidTimeZone } from "../utils/dates";

export const UNDO_SEND_CHOICES = [0, 5, 10, 20, 30] as const;

export const settingsSchema = z.object({
  theme: z.enum(["system", "light", "dark"]),
  defaultCalendarView: z.enum(["week", "month"]),
  /** 0 = Sunday … 6 = Saturday */
  weekStartsOn: z.number().int().min(0).max(6),
  timeZone: z.string(),
  /** true: follows the browser (D64); false: chosen here. */
  timeZoneAuto: z.boolean(),
  undoSendSeconds: z.number().int(),
  shortcutsEnabled: z.boolean(),
});
export type Settings = z.infer<typeof settingsSchema>;

export const settingsUpdateSchema = z
  .object({
    theme: z.enum(["system", "light", "dark"]),
    defaultCalendarView: z.enum(["week", "month"]),
    weekStartsOn: z.number().int().min(0).max(6),
    timeZone: z
      .string()
      .max(100)
      .refine(isValidTimeZone, { message: "Pick a time zone from the list." }),
    timeZoneAuto: z.boolean(),
    undoSendSeconds: z
      .number()
      .int()
      .refine((n) => (UNDO_SEND_CHOICES as readonly number[]).includes(n), {
        message: "Pick 0, 5, 10, 20 or 30 seconds.",
      }),
    shortcutsEnabled: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to change." });
export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>;

/** Words for History ("Changed settings: theme and time zone"). */
export const SETTING_NAMES: Record<keyof Settings, string> = {
  theme: "theme",
  defaultCalendarView: "calendar view",
  weekStartsOn: "first day of the week",
  timeZone: "time zone",
  timeZoneAuto: "time zone",
  undoSendSeconds: "undo send",
  shortcutsEnabled: "keyboard shortcuts",
};
