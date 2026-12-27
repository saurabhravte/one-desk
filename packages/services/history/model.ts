import { z } from "zod";
import { pageOutputSchema } from "../utils/pagination";

/** Mirrors the `history_action` DB enum (a test keeps them identical). */
export const historyActions = [
  "email_sent",
  "email_replied",
  "email_forwarded",
  "email_archived",
  "email_unarchived",
  "email_labeled",
  "email_unlabeled",
  "email_trashed",
  "email_restored",
  "email_read_changed",
  "draft_saved",
  "event_created",
  "event_updated",
  "event_deleted",
  "invite_sent",
  "ai_session_started",
  "ai_action",
  "app_action",
  "priority_assigned",
  "priority_overridden",
  "filter_applied",
  "integration_connected",
  "integration_disconnected",
  "login",
  "logout",
  "session_revoked",
  "settings_changed",
  "ai_key_added",
  "ai_key_removed",
  "feature_requested",
  "plan_changed",
  "undo",
] as const;

export const historyActionSchema = z.enum(historyActions);
export type HistoryAction = z.infer<typeof historyActionSchema>;

export const historySourceSchema = z.enum(["user", "ai", "system"]);
export type HistorySource = z.infer<typeof historySourceSchema>;

/** What a service records alongside an action (always in the same transaction). */
/**
 * What History's Undo runs for an entry (stored in `undo_payload`, T7.1). Entries without
 * one (older rows, event edits and deletions) can only be undone from their own toast.
 */
export const undoPlanSchema = z.discriminatedUnion("inverse", [
  z.object({
    inverse: z.enum([
      "archive",
      "unarchive",
      "trash",
      "restore",
      "markRead",
      "markUnread",
      "star",
      "unstar",
    ]),
    threadIds: z.array(z.string().min(1).max(200)).min(1).max(500),
  }),
  z.object({
    inverse: z.enum(["labelOn", "labelOff"]),
    threadIds: z.array(z.string().min(1).max(200)).min(1).max(500),
    labelId: z.string().min(1).max(200),
  }),
  z.object({ inverse: z.literal("deleteEvent"), eventId: z.uuid() }),
  z.object({
    inverse: z.literal("restoreSettings"),
    previous: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  }),
]);
export type UndoPlan = z.infer<typeof undoPlanSchema>;

export const historyEntrySchema = z.object({
  action: historyActionSchema,
  source: historySourceSchema,
  /** Plain-language line shown in the History tab, e.g. "Signed in on Chrome". */
  summary: z.string().min(1).max(300),
  entityType: z.string().max(50).optional(),
  entityId: z.string().max(200).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  undoable: z.boolean().optional(),
  undoPayload: z.record(z.string(), z.unknown()).optional(),
  agentSessionId: z.uuid().optional(),
});
export type HistoryEntry = z.infer<typeof historyEntrySchema>;

// ── History page (T7.1) ──────────────────────────────────────────────────────

export const historyCategories = ["mail", "calendar", "assistant", "apps", "account"] as const;
export const historyCategorySchema = z.enum(historyCategories);
export type HistoryCategory = z.infer<typeof historyCategorySchema>;

/** Which filter chip an action belongs to. */
export const CATEGORY_OF: Record<HistoryAction, HistoryCategory> = {
  email_sent: "mail",
  email_replied: "mail",
  email_forwarded: "mail",
  email_archived: "mail",
  email_unarchived: "mail",
  email_labeled: "mail",
  email_unlabeled: "mail",
  email_trashed: "mail",
  email_restored: "mail",
  email_read_changed: "mail",
  draft_saved: "mail",
  priority_assigned: "mail",
  priority_overridden: "mail",
  filter_applied: "mail",
  event_created: "calendar",
  event_updated: "calendar",
  event_deleted: "calendar",
  invite_sent: "calendar",
  ai_session_started: "assistant",
  ai_action: "assistant",
  app_action: "apps",
  integration_connected: "apps",
  integration_disconnected: "apps",
  login: "account",
  logout: "account",
  session_revoked: "account",
  settings_changed: "account",
  ai_key_added: "account",
  ai_key_removed: "account",
  feature_requested: "account",
  plan_changed: "account",
  undo: "account",
};

export function actionsIn(categories: readonly HistoryCategory[]): HistoryAction[] {
  return historyActions.filter((a) => categories.includes(CATEGORY_OF[a]));
}

const localDate = z.iso.date();

export const historyListInputSchema = z
  .object({
    categories: z.array(historyCategorySchema).max(historyCategories.length).optional(),
    /** "Done by": you or the assistant. */
    source: z.enum(["user", "ai"]).optional(),
    /** Local dates in the person's time zone, both included. */
    from: localDate.optional(),
    to: localDate.optional(),
    cursor: z.string().min(1).max(512).optional(),
    limit: z.number().int().min(1).max(100).default(25),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: "The start date must be on or before the end date.",
    path: ["to"],
  });
export type HistoryListInput = z.infer<typeof historyListInputSchema>;

export const historyItemSchema = z.object({
  id: z.uuid(),
  action: historyActionSchema,
  category: historyCategorySchema,
  source: historySourceSchema,
  summary: z.string(),
  createdAt: z.string(),
  details: z.array(z.object({ label: z.string(), value: z.string() })),
  canUndo: z.boolean(),
  /** Said in the confirm step when undoing has a side effect (guests told…). */
  undoWarning: z.string().nullable(),
  undoneAt: z.string().nullable(),
  agentSessionId: z.uuid().nullable(),
});
export type HistoryItem = z.infer<typeof historyItemSchema>;
export const historyListOutputSchema = pageOutputSchema(historyItemSchema);

export const historyStatsInputSchema = z.object({
  days: z
    .number()
    .int()
    .refine((d) => d === 7 || d === 30 || d === 90, { message: "Pick 7, 30 or 90 days." })
    .default(30),
});
export const historyStatsOutputSchema = z.object({
  timeZone: z.string(),
  days: z.array(
    z.object({
      date: z.string(),
      mail: z.number().int(),
      calendar: z.number().int(),
      assistant: z.number().int(),
      apps: z.number().int(),
      account: z.number().int(),
    }),
  ),
  totals: z.object({ you: z.number().int(), assistant: z.number().int() }),
});
export type HistoryStats = z.infer<typeof historyStatsOutputSchema>;

export const historyUndoInputSchema = z.object({ id: z.uuid() });
export const historyUndoOutputSchema = z.object({ message: z.string() });

/** How long after the fact History still offers Undo. */
export const UNDO_WINDOW_DAYS = 30;
