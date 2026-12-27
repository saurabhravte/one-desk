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
/** The person's own priority for a conversation (T5.2); the assistant won't change it. */
export const setPriorityInputSchema = z.object({
  threadId: threadIdSchema,
  level: priorityLevelSchema,
});
export const setPriorityOutputSchema = z.object({
  level: priorityLevelSchema,
  count: z.number().int().positive(),
});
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

// ── compose (T3.2 send/reply/forward/drafts, T3.3 undo-send, T3.6) ─────────────

/** Gmail draft ids look like "r-1234…". */
export const draftIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

/** A Message-ID header value, angle brackets included. */
const messageIdHeaderSchema = z
  .string()
  .max(998)
  .regex(/^<[^\s<>]+>$/);

/** A recipient as typed in compose. */
export const recipientSchema = z.object({
  email: z.email().max(254),
  name: z.string().trim().max(200).default(""),
});
export type Recipient = z.infer<typeof recipientSchema>;
const recipientsSchema = z.array(recipientSchema).max(100).default([]);

export const composeModes = ["new", "reply", "replyAll", "forward"] as const;
export const composeModeSchema = z.enum(composeModes);
export type ComposeMode = z.infer<typeof composeModeSchema>;

/**
 * Where a reply sits in its conversation. Worked out by the server (composeContext,
 * getDraft) and sent back unchanged with each save; it only shapes the sender's own
 * message, and every part is pattern-checked.
 */
export const threadingSchema = z.object({
  threadId: threadIdSchema,
  inReplyTo: messageIdHeaderSchema.nullable(),
  references: z.array(messageIdHeaderSchema).max(50),
});
export type Threading = z.infer<typeof threadingSchema>;

/** An attachment waiting in mail_uploads. */
export const uploadSchema = z.object({
  id: z.uuid(),
  filename: z.string(),
  mimeType: z.string(),
  size: z.number().int().nonnegative(),
});
export type Upload = z.infer<typeof uploadSchema>;

/** Everything in the compose form. Plain text only, like everything OneDesk shows. */
export const composeInputSchema = z.object({
  /** Set once the draft exists in Gmail (after the first save). */
  draftId: draftIdSchema.optional(),
  mode: composeModeSchema.default("new"),
  threading: threadingSchema.nullable().default(null),
  to: recipientsSchema,
  cc: recipientsSchema,
  bcc: recipientsSchema,
  subject: z.string().max(998).default(""),
  body: z.string().max(200_000).default(""),
  attachmentIds: z.array(z.uuid()).max(20).default([]),
});
export type ComposeInput = z.input<typeof composeInputSchema>;
export type ComposeFields = z.output<typeof composeInputSchema>;

/** The compose form filled in: a reply/forward to start from, or a saved draft. */
export const composeStateSchema = z.object({
  draftId: draftIdSchema.nullable(),
  mode: composeModeSchema,
  threading: threadingSchema.nullable(),
  to: z.array(recipientSchema),
  cc: z.array(recipientSchema),
  bcc: z.array(recipientSchema),
  subject: z.string(),
  body: z.string(),
  attachments: z.array(uploadSchema),
  /** Files that couldn't come along (over the size limit), by name. */
  leftOut: z.array(z.string()),
});
export type ComposeState = z.infer<typeof composeStateSchema>;

export const composeContextInputSchema = z.object({
  mode: z.enum(["reply", "replyAll", "forward"]),
  /** emails.id of the message being answered or forwarded. */
  messageId: z.uuid(),
});

export const draftInputSchema = z.object({ draftId: draftIdSchema });
export const deleteDraftInputSchema = draftInputSchema.extend({
  /** Attachments of the draft that can go now. */
  attachmentIds: z.array(z.uuid()).max(20).default([]),
});

export const saveDraftOutputSchema = z.object({ draftId: draftIdSchema });

export const draftSummarySchema = z.object({
  draftId: z.string(),
  subject: z.string(),
  /** Who it's to, as shown in the list ("Asha Rao, Karan"). */
  to: z.string(),
  snippet: z.string(),
  updatedAt: z.iso.datetime(),
});
export const draftsOutputSchema = z.object({ items: z.array(draftSummarySchema) });
export type DraftSummary = z.infer<typeof draftSummarySchema>;

export const sendOutputSchema = z.object({
  actionId: z.uuid(),
  draftId: draftIdSchema,
  /** When it actually goes, unless undone first. */
  sendAt: z.iso.datetime(),
  undoSeconds: z.number().int().min(0).max(30),
});
export type SendOutput = z.infer<typeof sendOutputSchema>;

export const sendActionInputSchema = z.object({ actionId: z.uuid() });
export const cancelSendOutputSchema = z.object({ draftId: draftIdSchema });

export const sendStatuses = ["pending", "running", "done", "cancelled", "failed"] as const;
export const sendStatusSchema = z.object({
  status: z.enum(sendStatuses),
  /** Plain words when it failed. */
  message: z.string().nullable(),
});
export type SendStatus = z.infer<typeof sendStatusSchema>;

export const createLabelInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give the label a name.")
    .max(100)
    .refine((n) => !/^\/|\/$|[\x00-\x1f]/.test(n), "Label names can't start or end with /."),
});
