import { z } from "zod";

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
  "undo",
] as const;

export const historyActionSchema = z.enum(historyActions);
export type HistoryAction = z.infer<typeof historyActionSchema>;

export const historySourceSchema = z.enum(["user", "ai", "system"]);
export type HistorySource = z.infer<typeof historySourceSchema>;

/** What a service records alongside an action (always in the same transaction). */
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