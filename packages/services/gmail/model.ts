import { z } from "zod";

export const priorityLevelSchema = z.enum(["urgent", "important", "normal", "low"]);
export type PriorityLevel = z.infer<typeof priorityLevelSchema>;

/** Inbox tabs and folders (PRD FR-E1). Priority tabs fill once the assistant classifies (Phase 5). */
export const mailViews = [
  "inbox",
  "unread",
  "starred",
  "urgent",
  "important",
  "sent",
  "archive",
  "trash",
] as const;
export const mailViewSchema = z.enum(mailViews);
export type MailView = z.infer<typeof mailViewSchema>;

export const addressSchema = z.object({ name: z.string(), email: z.string() });

/** Gmail thread ids are hex strings; label ids are short tokens. Bounded either way. */
export const threadIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);
export const labelIdSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9_\-:./ ]+$/);

export const listInputSchema = z.object({
  view: mailViewSchema.default("inbox"),
  /** Only conversations with this user label. */
  label: labelIdSchema.optional(),
  /** Opaque cursor from the previous page. */
  cursor: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(100).default(50),
});
export type ListInput = z.input<typeof listInputSchema>;

/** One conversation in the list: its newest message in the view, plus counts. */
export const conversationSchema = z.object({
  id: z.uuid(),
  threadId: z.string(),
  fromName: z.string(),
  fromEmail: z.string(),
  subject: z.string(),
  snippet: z.string(),
  receivedAt: z.iso.datetime(),
  isUnread: z.boolean(),
  isStarred: z.boolean(),
  hasAttachments: z.boolean(),
  labelIds: z.array(z.string()),
  messageCount: z.number().int().positive(),
  /** null = not classified yet (shown as Normal). */
  priority: priorityLevelSchema.nullable(),
});
export type Conversation = z.infer<typeof conversationSchema>;

export const syncStateSchema = z.object({
  connected: z.boolean(),
  /** True until the first import (90 days / 2,000 messages) has finished. */
  importing: z.boolean(),
  lastSyncedAt: z.iso.datetime().nullable(),
});
export type SyncState = z.infer<typeof syncStateSchema>;

export const listOutputSchema = z.object({
  items: z.array(conversationSchema),
  nextCursor: z.string().nullable(),
  sync: syncStateSchema,
});
export type ListOutput = z.infer<typeof listOutputSchema>;

export const attachmentSchema = z.object({
  partId: z.string(),
  filename: z.string(),
  mimeType: z.string(),
  size: z.number().int().nonnegative(),
});

export const threadMessageSchema = z.object({
  id: z.uuid(),
  externalId: z.string(),
  fromName: z.string(),
  fromEmail: z.string(),
  to: z.array(addressSchema),
  cc: z.array(addressSchema),
  receivedAt: z.iso.datetime(),
  /** Plain text (HTML already reduced to text). Empty when the message has no body. */
  bodyText: z.string(),
  isUnread: z.boolean(),
  attachments: z.array(attachmentSchema),
});

export const threadSchema = z.object({
  threadId: z.string(),
  subject: z.string(),
  isStarred: z.boolean(),
  isArchived: z.boolean(),
  isTrashed: z.boolean(),
  isUnread: z.boolean(),
  labelIds: z.array(z.string()),
  priority: priorityLevelSchema.nullable(),
  messages: z.array(threadMessageSchema),
  /** True when Gmail couldn't be reached and this is what OneDesk had saved. */
  offline: z.boolean(),
});
export type Thread = z.infer<typeof threadSchema>;

export const threadInputSchema = z.object({ threadId: threadIdSchema });

/** Actions on whole conversations (what the list and thread view act on). */
export const threadsInputSchema = z.object({
  threadIds: z.array(threadIdSchema).min(1).max(100),
});
export const markReadInputSchema = threadsInputSchema.extend({
  read: z.boolean(),
  /** Opened a thread (not a deliberate toggle): no history entry. */
  auto: z.boolean().default(false),
});
export const starInputSchema = threadsInputSchema.extend({ starred: z.boolean() });
export const labelInputSchema = threadsInputSchema.extend({
  labelId: labelIdSchema,
  on: z.boolean(),
});

export const labelSchema = z.object({
  id: z.string(),
  name: z.string(),
  unread: z.number().int().nonnegative(),
});

export const syncOutputSchema = z.object({
  /** Messages added or updated by this sync. */
  changed: z.number().int().nonnegative(),
  /** True when the full import was (re)started in the background. */
  importStarted: z.boolean(),
  sync: syncStateSchema,
});
export type SyncOutput = z.infer<typeof syncOutputSchema>;

export const actionResultSchema = z.object({ count: z.number().int().nonnegative() });
