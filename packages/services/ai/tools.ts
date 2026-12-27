/**
 * The assistant's tools (T5.4, Q4 option A): a short allowlist with typed arguments.
 * The person's id is never an argument: every tool is bound to the signed-in person by
 * the server, and reads go through their own row-level-secured data. Reading tools run
 * straight away; `draft_email` and `create_event` only PROPOSE (agent.ts holds them with
 * Corsair for the person to approve). No generic "run anything" tool exists.
 */
import { and, desc, eq, ilike, or, sql } from "@repo/database";
import { emailsTable } from "@repo/database/schema";
import { z } from "zod";
import type CalendarService from "../calendar";
import type GmailService from "../gmail";
import { withUserTx } from "../utils/db-context";
import type { ToolSpec } from "./prompts";

const emailList = (max: number) => z.array(z.email().max(254)).max(max);
const isoOrDate = z.union([
  z.iso.datetime({ offset: true }),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
]);

export const toolArgs = {
  search_mail: z.object({
    query: z.string().trim().min(1).max(200),
    limit: z.number().int().min(1).max(10).default(5),
  }),
  read_mail: z.object({ id: z.uuid() }),
  find_contact: z.object({ name: z.string().trim().min(1).max(100) }),
  list_events: z
    .object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) })
    .refine((r) => Date.parse(r.to) > Date.parse(r.from), { message: "'to' must be after 'from'" })
    .refine((r) => Date.parse(r.to) - Date.parse(r.from) <= 31 * 86_400_000, {
      message: "at most 31 days at a time",
    }),
  draft_email: z.object({
    to: emailList(20).min(1),
    cc: emailList(20).default([]),
    subject: z.string().trim().max(300).default(""),
    body: z.string().min(1).max(10_000),
    /** OneDesk message id this answers (from search_mail / read_mail). */
    reply_to_id: z.uuid().nullable().default(null),
  }),
  create_event: z
    .object({
      title: z.string().trim().min(1).max(300),
      all_day: z.boolean().default(false),
      start: isoOrDate,
      end: isoOrDate,
      guests: emailList(50).default([]),
      location: z.string().trim().max(500).default(""),
      description: z.string().max(4_000).default(""),
      add_meet: z.boolean().default(false),
    })
    .refine(
      (e) => (e.all_day ? isDate(e.start) && isDate(e.end) : !isDate(e.start) && !isDate(e.end)),
      {
        message:
          "all-day events use dates (YYYY-MM-DD); timed events use date-times with an offset",
      },
    ),
};

export type ToolName = keyof typeof toolArgs;
export const TOOL_NAMES = Object.keys(toolArgs) as ToolName[];
export const PROPOSING_TOOLS: ReadonlySet<ToolName> = new Set(["draft_email", "create_event"]);

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: "search_mail",
    description: "Finds the person's emails by words, names or addresses (newest first).",
    args: '{"query": string, "limit"?: 1-10}',
  },
  {
    name: "read_mail",
    description: "Reads one email in full (use an id from search_mail).",
    args: '{"id": string}',
  },
  {
    name: "find_contact",
    description: "Finds email addresses the person has exchanged mail with, by name.",
    args: '{"name": string}',
  },
  {
    name: "list_events",
    description: "Lists the person's calendar events between two times (at most 31 days).",
    args: '{"from": ISO date-time with offset, "to": ISO date-time with offset}',
  },
  {
    name: "draft_email",
    description:
      "Proposes an email for the person to approve (it is NOT sent). For a reply, pass " +
      "reply_to_id; the original is quoted automatically.",
    args: '{"to": [email], "cc"?: [email], "subject": string, "body": string, "reply_to_id"?: string|null}',
  },
  {
    name: "create_event",
    description:
      "Proposes a calendar event for the person to approve (it is NOT created). Guests " +
      "get Google's invitation after approval; add_meet adds a Google Meet link.",
    args:
      '{"title": string, "start": ISO date-time with offset (or YYYY-MM-DD if all_day), ' +
      '"end": same, "all_day"?: boolean, "guests"?: [email], "location"?: string, ' +
      '"description"?: string, "add_meet"?: boolean}',
  },
];

export type ReadTools = {
  gmail: GmailService;
  calendar: CalendarService;
};

/** Runs a reading tool for the person. The result is shown to the model as untrusted data. */
export async function runReadTool(
  deps: ReadTools,
  userId: string,
  name: Exclude<ToolName, "draft_email" | "create_event">,
  args: unknown,
): Promise<unknown> {
  switch (name) {
    case "search_mail": {
      const { query, limit } = toolArgs.search_mail.parse(args);
      const like = `%${query.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      const rows = await withUserTx(userId, (tx) =>
        tx
          .select({
            id: emailsTable.id,
            from: emailsTable.fromEmail,
            fromName: emailsTable.fromName,
            subject: emailsTable.subject,
            snippet: emailsTable.snippet,
            receivedAt: emailsTable.receivedAt,
          })
          .from(emailsTable)
          .where(
            and(
              eq(emailsTable.userId, userId),
              eq(emailsTable.isTrashed, false),
              or(
                sql`${emailsTable.searchTsv} @@ websearch_to_tsquery('simple', ${query})`,
                ilike(emailsTable.fromEmail, like),
                ilike(emailsTable.fromName, like),
                ilike(emailsTable.subject, like),
              ),
            ),
          )
          .orderBy(desc(emailsTable.receivedAt))
          .limit(limit),
      );
      return rows.map((r) => ({ ...r, receivedAt: r.receivedAt.toISOString() }));
    }
    case "read_mail": {
      const { id } = toolArgs.read_mail.parse(args);
      const [row] = await withUserTx(userId, (tx) =>
        tx
          .select({ threadId: emailsTable.threadId })
          .from(emailsTable)
          .where(and(eq(emailsTable.userId, userId), eq(emailsTable.id, id))),
      );
      if (!row) return { error: "No email with that id." };
      const thread = await deps.gmail.thread(userId, row.threadId);
      const message = thread.messages.find((m) => m.id === id);
      if (!message) return { error: "No email with that id." };
      return {
        id: message.id,
        subject: thread.subject,
        from: message.fromName ? `${message.fromName} <${message.fromEmail}>` : message.fromEmail,
        to: message.to.map((a) => a.email),
        cc: message.cc.map((a) => a.email),
        receivedAt: message.receivedAt,
        body: message.bodyText,
        attachments: message.attachments.map((a) => a.filename),
      };
    }
    case "find_contact": {
      const { name } = toolArgs.find_contact.parse(args);
      const like = `%${name.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      // Senders and recipients whose name or address matches, most mail first.
      const rows = await withUserTx(userId, (tx) =>
        tx.execute<{ email: string; name: string; messages: number }>(sql`
          SELECT lower(c.email) AS email, max(c.name) AS name, count(*)::int AS messages
          FROM (
            SELECT e.from_email AS email, e.from_name AS name FROM ${emailsTable} e
              WHERE e.user_id = ${userId}
            UNION ALL
            SELECT r->>'email', coalesce(r->>'name', '') FROM ${emailsTable} e,
              jsonb_array_elements(e.to_recipients || e.cc) r
              WHERE e.user_id = ${userId}
          ) c
          WHERE c.email ILIKE ${like} OR c.name ILIKE ${like}
          GROUP BY lower(c.email)
          ORDER BY messages DESC
          LIMIT 5`),
      );
      return rows.rows;
    }
    case "list_events": {
      const { from, to } = toolArgs.list_events.parse(args);
      const { events } = await deps.calendar.range(userId, {
        from: new Date(from).toISOString(),
        to: new Date(to).toISOString(),
      });
      return events.map((e) => ({
        id: e.id,
        title: e.title,
        start: e.startAt,
        end: e.endAt,
        allDay: e.allDay,
        location: e.location,
        guests: e.attendeeCount,
        meet: e.meetUrl !== null,
      }));
    }
  }
}

function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}
