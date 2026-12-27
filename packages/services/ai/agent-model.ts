import { z } from "zod";

/** What a proposed email will be, as the preview card shows it. */
export const emailActionSchema = z.object({
  kind: z.literal("email"),
  to: z.array(z.string()),
  cc: z.array(z.string()),
  subject: z.string(),
  body: z.string(),
  /** Set when it answers one of the person's messages (the quote is added on send). */
  inReplyTo: z.object({ subject: z.string(), from: z.string() }).nullable(),
  /** Recipients the person has never written to or heard from (T5.9: shown in red). */
  unfamiliar: z.array(z.string()),
});

/** What a proposed event will be, as the preview card shows it. */
export const eventActionSchema = z.object({
  kind: z.literal("event"),
  title: z.string(),
  allDay: z.boolean(),
  /** Timed: ISO instants. All-day: YYYY-MM-DD, end inclusive. */
  start: z.string(),
  end: z.string(),
  timeZone: z.string(),
  location: z.string(),
  description: z.string(),
  guests: z.array(z.string()),
  meet: z.boolean(),
  unfamiliar: z.array(z.string()),
});

/** A write in one of the Phase 6 apps (a Slack message, a GitHub issue, a sheet row…). */
export const appActionSchema = z.object({
  kind: z.literal("app"),
  app: z.enum([
    "google_drive",
    "google_sheets",
    "google_docs",
    "google_meet",
    "slack",
    "github",
    "jira",
  ]),
  operation: z.string(),
  title: z.string(),
  lines: z.array(z.object({ label: z.string(), value: z.string() })),
  /** A message, description or document text, shown in full. */
  body: z.string().nullable(),
  unfamiliar: z.array(z.string()),
});

export const agentActionSchema = z.discriminatedUnion("kind", [
  emailActionSchema,
  eventActionSchema,
  appActionSchema,
]);
export type AgentAction = z.infer<typeof agentActionSchema>;

export const agentActionStatusSchema = z.enum([
  "pending",
  "running",
  "done",
  "denied",
  "failed",
  "expired",
]);

export const agentMessageSchema = z.object({
  id: z.uuid(),
  role: z.enum(["user", "assistant", "action"]),
  content: z.string(),
  createdAt: z.iso.datetime(),
  action: agentActionSchema.nullable(),
  actionStatus: agentActionStatusSchema.nullable(),
  /** Plain words when an action failed. */
  error: z.string().nullable(),
});
export type AgentMessage = z.infer<typeof agentMessageSchema>;

export const agentSessionSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  updatedAt: z.iso.datetime(),
  /** Actions in it still waiting for the person. */
  pending: z.number().int().nonnegative(),
});

export const sessionsOutputSchema = z.object({ items: z.array(agentSessionSummarySchema) });

export const sessionInputSchema = z.object({ id: z.uuid() });
export const sessionOutputSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  messages: z.array(agentMessageSchema),
  /** Questions the assistant may still ask before it has to act (D18). */
  questionsLeft: z.number().int().min(0).max(3),
});

/** Longest message a person can send the assistant. */
export const AGENT_MESSAGE_MAX = 4_000;

export const sendInputSchema = z.object({
  /** Leave out to start a new conversation. */
  sessionId: z.uuid().optional(),
  // Refinements, so people read these words (the tRPC formatter passes custom messages, D91).
  text: z
    .string()
    .trim()
    .refine((t) => t.length > 0, { message: "Type a message first." })
    .refine((t) => t.length <= AGENT_MESSAGE_MAX, {
      message: "That message is too long. Shorten it and try again.",
    }),
});
export const sendOutputSchema = z.object({
  sessionId: z.uuid(),
  /** Everything new in the conversation: your message, replies and previews. */
  messages: z.array(agentMessageSchema),
});

export const actionInputSchema = z.object({ messageId: z.uuid() });
export const actionOutputSchema = z.object({ message: agentMessageSchema });

const emails = (max: number) =>
  z
    .array(z.email({ message: "Check the email addresses." }).max(254))
    .max(max, { message: `At most ${max} people.` });

/** Changes the person makes on a preview card before approving. */
export const editActionInputSchema = z.object({
  messageId: z.uuid(),
  email: z
    .object({
      to: emails(20).refine((list) => list.length > 0, { message: "Add at least one recipient." }),
      cc: emails(20).default([]),
      subject: z.string().trim().max(300),
      body: z.string().max(10_000),
    })
    .optional(),
  event: z
    .object({
      title: z
        .string()
        .trim()
        .max(300)
        .refine((t) => t.length > 0, { message: "Give the event a title." }),
      start: z.iso.datetime({ offset: true }),
      end: z.iso.datetime({ offset: true }),
      guests: emails(50).default([]),
      location: z.string().trim().max(500).default(""),
      meet: z.boolean().default(false),
    })
    .optional(),
});

export const deleteSessionOutputSchema = z.object({ deleted: z.boolean() });

/** The assistant's recent actions, for the chat's History panel (T5.8). */
export const recentActionsOutputSchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      summary: z.string(),
      createdAt: z.iso.datetime(),
      sessionId: z.uuid().nullable(),
    }),
  ),
});
