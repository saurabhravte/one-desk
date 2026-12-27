/**
 * Writing mail (T3.2 send/reply/forward/drafts, T3.3 undo-send, T3.6; D83–D85).
 *
 * - Everything being written lives in Gmail as a draft. Saving rebuilds the whole
 *   message (utils/mime.ts) and creates or replaces the draft.
 * - Send = save the draft, then a `scheduled_actions` row + a delayed `gmail-send` job
 *   sends that draft when the undo window ends. Undo cancels the row; the draft stays,
 *   so the message goes back into the editor. The row, not the job, decides: the job
 *   claims `pending` → `running` atomically, so Undo and the send can't both win.
 * - Attachments wait in `mail_uploads` (owner-only, a day at most) and are written
 *   into the draft each time it's saved; forwarding or reopening a draft copies the
 *   files from Gmail into uploads first.
 * - Nothing here logs message content, names or addresses.
 */
import { and, eq, inArray, lt, sql, type Tx } from "@repo/database";
import {
  connectedAccountsTable,
  emailsTable,
  mailUploadsTable,
  MAIL_UPLOAD_MAX_BYTES,
  scheduledActionsTable,
  userSettingsTable,
  usersTable,
  type SendEmailPayload,
} from "@repo/database/schema";
import { logger } from "@repo/logger";
import { z } from "zod";
import { getCorsair, type CorsairGateway, type GmailApiMessage } from "../clients/corsair";
import type HistoryService from "../history";
import { withSystemTx, withUserTx } from "../utils/db-context";
import {
  AppError,
  ConflictError,
  IntegrationNotConnectedError,
  NotFoundError,
  ReconnectRequiredError,
  ValidationError,
} from "../utils/errors";
import { enqueueJob, getJobQueue } from "../utils/jobs";
import { buildMime, MimeError, prefixSubject, toRaw, type MimeAttachment } from "../utils/mime";
import type GmailService from "./index";
import { httpStatus } from "./index";
import type {
  ComposeFields,
  ComposeMode,
  ComposeState,
  DraftSummary,
  Recipient,
  SendOutput,
  SendStatus,
  Threading,
  Upload,
} from "./model";
import {
  attachmentsOf,
  bodyText,
  decodeWords,
  header,
  parseAddressList,
  parseMessage,
  type Address,
} from "./parse";

/** Attachments per message, all together (D85): what Gmail takes through Corsair today. */
export const ATTACHMENTS_MAX_BYTES = MAIL_UPLOAD_MAX_BYTES;
/** Attachments waiting per person (uploads not sent or expired yet). */
export const MAX_WAITING_UPLOADS = 50;
const DEFAULT_UNDO_SECONDS = 10;
const QUOTE_MAX_CHARS = 20_000;
const DRAFTS_SHOWN = 25;
const REPLY_HEADERS = [
  "From",
  "To",
  "Cc",
  "Subject",
  "Date",
  "Message-ID",
  "References",
  "Reply-To",
];
const MB = 1024 * 1024;

type Account = typeof connectedAccountsTable.$inferSelect;
type SendFailure =
  "gmail_refused" | "not_connected" | "reconnect" | "draft_missing" | "queue_unavailable";

const FAILURE_MESSAGES: Record<SendFailure, string> = {
  gmail_refused: "Gmail didn't send it. It's still in your drafts.",
  not_connected: "Gmail isn't connected, so it wasn't sent. It's still in your drafts.",
  reconnect: "Reconnect Gmail to send it. It's still in your drafts.",
  draft_missing: "The draft was removed in Gmail, so nothing was sent.",
  queue_unavailable: "We couldn't schedule the send. It's still in your drafts.",
};

const emailCheck = z.email();

export class SendNotScheduledError extends AppError {
  readonly code = "SERVICE_UNAVAILABLE";
  constructor() {
    super("send not scheduled", FAILURE_MESSAGES.queue_unavailable);
  }
}

export default class ComposeService {
  constructor(
    private readonly history: HistoryService,
    private readonly gmail: GmailService,
    private readonly corsair: () => CorsairGateway | null = getCorsair,
  ) {}

  // ── starting a message ──────────────────────────────────────────────────────

  /** The compose form for a reply, reply-all or forward of one of the person's messages. */
  async context(
    userId: string,
    mode: "reply" | "replyAll" | "forward",
    messageId: string,
  ): Promise<ComposeState> {
    const { account, gateway } = await this.gmail.requireGmail(userId);
    const { row, timeZone } = await withUserTx(userId, async (tx) => {
      const [row] = await tx
        .select()
        .from(emailsTable)
        .where(and(eq(emailsTable.userId, userId), eq(emailsTable.id, messageId)));
      return { row, timeZone: await this.timeZone(tx, userId) };
    });
    if (!row) throw new NotFoundError("message");

    const message = await this.gmail.call(userId, () =>
      gateway.gmail.getMessage(userId, row.externalId, "full"),
    );
    const h = (name: string) => header(message.payload, name);
    const me = (account.accountEmail ?? "").toLowerCase();
    const from = validAddresses(parseAddressList(h("From")))[0] ?? {
      name: row.fromName,
      email: row.fromEmail,
    };
    const toList = validAddresses(parseAddressList(h("To")));
    const ccList = validAddresses(parseAddressList(h("Cc")));
    const replyTo = validAddresses(parseAddressList(h("Reply-To")));
    const fromMe = me !== "" && from.email.toLowerCase() === me;
    const notMe = (list: Address[]) => list.filter((a) => a.email.toLowerCase() !== me);

    let to: Address[] = [];
    let cc: Address[] = [];
    if (mode !== "forward") {
      // Answering your own message goes to the people it went to.
      to = fromMe ? toList : replyTo.length ? replyTo : [from];
      if (mode === "replyAll") {
        to = [...to, ...(fromMe ? [] : notMe(toList))];
        cc = notMe(ccList);
      }
      to = unique(fromMe ? to : notMe(to));
      const inTo = new Set(to.map((a) => a.email.toLowerCase()));
      cc = unique(cc).filter((a) => !inTo.has(a.email.toLowerCase()));
    }

    const text = (bodyText(message.payload) ?? row.snippet).slice(0, QUOTE_MAX_CHARS);
    const date = formatDate(row.receivedAt, timeZone);
    const subject = decodeWords(h("Subject") ?? row.subject);
    const body =
      mode === "forward"
        ? [
            "",
            "",
            "---------- Forwarded message ---------",
            `From: ${display(from)}`,
            `Date: ${date}`,
            `Subject: ${subject}`,
            ...(toList.length ? [`To: ${toList.map(display).join(", ")}`] : []),
            ...(ccList.length ? [`Cc: ${ccList.map(display).join(", ")}`] : []),
            "",
            text,
          ].join("\n")
        : `\n\nOn ${date}, ${display(from)} wrote:\n${quote(text)}`;

    let attachments: Upload[] = [];
    let leftOut: string[] = [];
    if (mode === "forward") {
      ({ attachments, leftOut } = await this.copyAttachments(
        userId,
        gateway,
        row.externalId,
        message,
      ));
    }

    return {
      draftId: null,
      mode,
      threading: mode === "forward" ? null : threadingOf(row.threadId, message),
      to: to.map(recipient),
      cc: cc.map(recipient),
      bcc: [],
      subject: prefixSubject(mode === "forward" ? "Fwd" : "Re", subject),
      body,
      attachments,
      leftOut,
    };
  }

  // ── drafts ──────────────────────────────────────────────────────────────────

  /** Creates or replaces the Gmail draft with what's in the form. */
  async saveDraft(userId: string, input: ComposeFields): Promise<{ draftId: string }> {
    const { account, gateway } = await this.gmail.requireGmail(userId);
    const raw = await this.buildRaw(userId, account, input);
    const draftId = await this.gmail.call(userId, () =>
      this.writeDraft(userId, gateway, input, raw),
    );
    return { draftId };
  }

  /** The person's drafts, newest first (live from Gmail; OneDesk keeps no copy). */
  async drafts(userId: string): Promise<{ items: DraftSummary[] }> {
    const { gateway } = await this.gmail.requireGmail(userId);
    const list = await this.gmail.call(userId, () =>
      gateway.gmail.listDrafts(userId, { maxResults: DRAFTS_SHOWN }),
    );
    const items = await this.gmail.call(userId, () =>
      Promise.all(
        list.drafts.map(async ({ draftId }) => {
          const { message } = await gateway.gmail.getDraft(userId, draftId, "metadata");
          const to = parseAddressList(header(message.payload, "To"));
          return {
            draftId,
            subject: decodeWords(header(message.payload, "Subject") ?? ""),
            to: to.map((a) => a.name || a.email).join(", "),
            snippet: decodeEntitiesLite(message.snippet ?? ""),
            updatedAt: new Date(Number(message.internalDate ?? 0) || 0).toISOString(),
          };
        }),
      ),
    );
    items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { items };
  }

  /** A saved draft, back in the compose form (its attachments copied into uploads). */
  async draft(userId: string, draftId: string): Promise<ComposeState> {
    const { gateway } = await this.gmail.requireGmail(userId);
    const { message } = await this.gmail.call(userId, async () => {
      try {
        return await gateway.gmail.getDraft(userId, draftId, "full");
      } catch (error) {
        if (httpStatus(error) === 404) throw new NotFoundError("draft", { cause: error });
        throw error;
      }
    });
    const h = (name: string) => header(message.payload, name);
    const subject = decodeWords(h("Subject") ?? "");
    const threading =
      h("In-Reply-To") && message.threadId ? threadingOf(message.threadId, message, true) : null;
    const { attachments, leftOut } = message.id
      ? await this.copyAttachments(userId, gateway, message.id, message)
      : { attachments: [], leftOut: [] };
    return {
      draftId,
      mode: threading ? "reply" : /^\s*(fwd?|fw)\s*:/i.test(subject) ? "forward" : "new",
      threading,
      to: validAddresses(parseAddressList(h("To"))).map(recipient),
      cc: validAddresses(parseAddressList(h("Cc"))).map(recipient),
      bcc: validAddresses(parseAddressList(h("Bcc"))).map(recipient),
      subject,
      body: bodyText(message.payload) ?? "",
      attachments,
      leftOut,
    };
  }

  /** Discard: deletes the draft in Gmail (already gone is fine) and its uploads. */
  async deleteDraft(userId: string, draftId: string, attachmentIds: string[] = []): Promise<void> {
    const { gateway } = await this.gmail.requireGmail(userId);
    await this.gmail.call(userId, async () => {
      try {
        await gateway.gmail.deleteDraft(userId, draftId);
      } catch (error) {
        if (httpStatus(error) !== 404) throw error;
      }
    });
    await this.removeUploads(userId, attachmentIds);
  }

  // ── sending ─────────────────────────────────────────────────────────────────

  /**
   * Saves the draft and schedules it to go after the person's undo window
   * (user_settings.undo_send_seconds). The UI shows a preview before calling this.
   */
  async send(userId: string, input: ComposeFields, now: Date = new Date()): Promise<SendOutput> {
    if (input.to.length + input.cc.length + input.bcc.length === 0) {
      throw new ValidationError("no recipients", "Add at least one person to send this to.");
    }
    if (!getJobQueue().runsJobs) throw new SendNotScheduledError();
    const { draftId } = await this.saveDraft(userId, input);

    const { action, undoSeconds } = await withUserTx(userId, async (tx) => {
      const [settings] = await tx
        .select({ undoSendSeconds: userSettingsTable.undoSendSeconds })
        .from(userSettingsTable)
        .where(eq(userSettingsTable.userId, userId));
      const undoSeconds = settings?.undoSendSeconds ?? DEFAULT_UNDO_SECONDS;
      const payload: SendEmailPayload = {
        draftId,
        mode: input.mode,
        ...(input.threading ? { threadId: input.threading.threadId } : {}),
        uploadIds: input.attachmentIds,
        subject: input.subject.slice(0, 200),
        recipients: [...input.to, ...input.cc, ...input.bcc].map((r) => r.email),
      };
      const [action] = await tx
        .insert(scheduledActionsTable)
        .values({
          userId,
          kind: "send_email",
          payload,
          runAt: new Date(now.getTime() + undoSeconds * 1000),
        })
        .returning();
      return { action: action!, undoSeconds };
    });

    const queued = await enqueueJob(
      "gmail-send",
      { userId, actionId: action.id },
      { startAfterSeconds: undoSeconds, singletonKey: `gmail-send:${action.id}` },
    );
    if (!queued) {
      await this.finish(userId, action.id, "failed", "queue_unavailable");
      throw new SendNotScheduledError();
    }
    return {
      actionId: action.id,
      draftId,
      sendAt: action.runAt.toISOString(),
      undoSeconds,
    };
  }

  /** Undo send: only while it's still waiting. Gives back the draft to reopen. */
  async cancelSend(userId: string, actionId: string, now: Date = new Date()) {
    return withUserTx(userId, async (tx) => {
      const [cancelled] = await tx
        .update(scheduledActionsTable)
        .set({ status: "cancelled", finishedAt: now })
        .where(
          and(
            eq(scheduledActionsTable.id, actionId),
            eq(scheduledActionsTable.userId, userId),
            eq(scheduledActionsTable.status, "pending"),
          ),
        )
        .returning({ payload: scheduledActionsTable.payload });
      if (cancelled) return { draftId: cancelled.payload.draftId };
      const [row] = await tx
        .select({ status: scheduledActionsTable.status })
        .from(scheduledActionsTable)
        .where(
          and(eq(scheduledActionsTable.id, actionId), eq(scheduledActionsTable.userId, userId)),
        );
      if (!row) throw new NotFoundError("scheduled send");
      throw new ConflictError(
        `send is ${row.status}`,
        row.status === "cancelled"
          ? "That send was already undone."
          : "Too late to undo. It's already on its way.",
      );
    });
  }

  /** Where a scheduled send is, in plain words when it failed. */
  async sendStatus(userId: string, actionId: string): Promise<SendStatus> {
    const [row] = await withUserTx(userId, (tx) =>
      tx
        .select({ status: scheduledActionsTable.status, error: scheduledActionsTable.error })
        .from(scheduledActionsTable)
        .where(
          and(eq(scheduledActionsTable.id, actionId), eq(scheduledActionsTable.userId, userId)),
        ),
    );
    if (!row) throw new NotFoundError("scheduled send");
    return {
      status: row.status,
      message:
        row.status === "failed"
          ? (FAILURE_MESSAGES[row.error as SendFailure] ?? FAILURE_MESSAGES.gmail_refused)
          : null,
    };
  }

  /**
   * The `gmail-send` job: sends the draft unless it was undone. Never throws for a
   * Gmail refusal (the row records it and the draft stays); throws only to be retried
   * when woken before it's due.
   */
  async runScheduledSend(
    userId: string,
    actionId: string,
    now: Date = new Date(),
  ): Promise<SendStatus["status"]> {
    const claimed = await withUserTx(userId, async (tx) => {
      const [row] = await tx
        .update(scheduledActionsTable)
        .set({ status: "running" })
        .where(
          and(
            eq(scheduledActionsTable.id, actionId),
            eq(scheduledActionsTable.userId, userId),
            eq(scheduledActionsTable.status, "pending"),
            // A little early is fine (clocks); much earlier means woken by mistake.
            lt(scheduledActionsTable.runAt, new Date(now.getTime() + 5_000)),
          ),
        )
        .returning();
      if (row) return row;
      const [current] = await tx
        .select({ status: scheduledActionsTable.status })
        .from(scheduledActionsTable)
        .where(
          and(eq(scheduledActionsTable.id, actionId), eq(scheduledActionsTable.userId, userId)),
        );
      if (current?.status === "pending") throw new Error("scheduled send isn't due yet");
      return current?.status ?? null;
    });
    if (claimed === null) return "cancelled";
    if (typeof claimed === "string") return claimed;

    const payload = claimed.payload;
    const gateway = this.corsair();
    const account = await withUserTx(userId, (tx) =>
      tx
        .select()
        .from(connectedAccountsTable)
        .where(
          and(
            eq(connectedAccountsTable.userId, userId),
            eq(connectedAccountsTable.provider, "gmail"),
          ),
        )
        .then((rows) => rows[0]),
    );
    if (!gateway || !account) return this.finish(userId, actionId, "failed", "not_connected");

    let sent: { id: string; threadId: string };
    try {
      sent = await this.gmail.call(userId, () => gateway.gmail.sendDraft(userId, payload.draftId));
    } catch (error) {
      const code: SendFailure =
        error instanceof ReconnectRequiredError
          ? "reconnect"
          : error instanceof IntegrationNotConnectedError
            ? "not_connected"
            : httpStatus((error as { cause?: unknown }).cause) === 404
              ? "draft_missing"
              : "gmail_refused";
      logger.error("Scheduled send failed", { code });
      return this.finish(userId, actionId, "failed", code);
    }

    await this.showInSent(userId, account.id, gateway, sent.id);

    await withUserTx(userId, async (tx) => {
      await tx
        .update(scheduledActionsTable)
        .set({ status: "done", finishedAt: new Date() })
        .where(eq(scheduledActionsTable.id, actionId));
      if (payload.uploadIds.length) {
        await tx
          .delete(mailUploadsTable)
          .where(
            and(
              eq(mailUploadsTable.userId, userId),
              inArray(mailUploadsTable.id, payload.uploadIds),
            ),
          );
      }
      const { action, verb } = HISTORY[payload.mode];
      await this.history.log(tx, userId, {
        action,
        source: "user",
        summary: `${verb} “${payload.subject || "(no subject)"}” to ${people(payload.recipients)}`,
        entityType: "email_thread",
        entityId: sent.threadId,
        metadata: { recipients: payload.recipients.length },
        undoable: false,
      });
    });
    return "done";
  }

  /**
   * After the assistant's send was approved and Corsair ran it (D94): shows it in Sent
   * and records it, as the assistant's, against its conversation.
   */
  async recordApprovedSend(
    userId: string,
    sent: { id: string; threadId: string },
    meta: { mode: ComposeMode; subject: string; recipients: string[]; agentSessionId: string },
  ): Promise<void> {
    const gateway = this.corsair();
    const account = await withUserTx(userId, (tx) =>
      tx
        .select({ id: connectedAccountsTable.id })
        .from(connectedAccountsTable)
        .where(
          and(
            eq(connectedAccountsTable.userId, userId),
            eq(connectedAccountsTable.provider, "gmail"),
          ),
        )
        .then((rows) => rows[0]),
    );
    if (gateway && account) await this.showInSent(userId, account.id, gateway, sent.id);
    await withUserTx(userId, async (tx) => {
      const { action, verb } = HISTORY[meta.mode];
      await this.history.log(tx, userId, {
        action,
        source: "ai",
        summary: `${verb} “${meta.subject || "(no subject)"}” to ${people(meta.recipients)} (approved in the assistant)`,
        entityType: "email_thread",
        entityId: sent.threadId,
        metadata: { recipients: meta.recipients.length },
        undoable: false,
        agentSessionId: meta.agentSessionId,
      });
    });
  }

  /** Shows a just-sent message in Sent right away; the next sync would also bring it in. */
  private async showInSent(
    userId: string,
    accountId: string,
    gateway: CorsairGateway,
    messageId: string,
  ): Promise<void> {
    try {
      const message = await gateway.gmail.getMessage(userId, messageId, "full");
      const parsed = parseMessage(message, true);
      if (parsed) await this.gmail.saveMessages(userId, accountId, [parsed]);
    } catch {
      logger.warn("Sent message not saved yet; the next sync will bring it in");
    }
  }

  // ── attachments ─────────────────────────────────────────────────────────────

  /** Stores an uploaded file until it's sent (or for a day). */
  async saveUpload(
    userId: string,
    file: { filename: string; mimeType: string; data: Buffer },
    now: Date = new Date(),
  ): Promise<Upload> {
    if (file.data.length === 0) throw new ValidationError("empty file", "That file is empty.");
    if (file.data.length > MAIL_UPLOAD_MAX_BYTES) {
      throw new ValidationError(
        "file too big",
        `Files can be up to ${MAIL_UPLOAD_MAX_BYTES / MB} MB.`,
      );
    }
    const filename = cleanFileName(file.filename);
    const mimeType = cleanMimeType(file.mimeType);
    return withUserTx(userId, async (tx) => {
      await tx
        .delete(mailUploadsTable)
        .where(and(eq(mailUploadsTable.userId, userId), lt(mailUploadsTable.expiresAt, now)));
      const [{ waiting }] = (await tx
        .select({ waiting: sql<number>`count(*)::int` })
        .from(mailUploadsTable)
        .where(eq(mailUploadsTable.userId, userId))) as [{ waiting: number }];
      if (waiting >= MAX_WAITING_UPLOADS) {
        throw new ValidationError(
          "too many uploads",
          "You have a lot of attachments waiting. Send or discard a draft first.",
        );
      }
      const [row] = await tx
        .insert(mailUploadsTable)
        .values({ userId, filename, mimeType, size: file.data.length, data: file.data })
        .returning({
          id: mailUploadsTable.id,
          filename: mailUploadsTable.filename,
          mimeType: mailUploadsTable.mimeType,
          size: mailUploadsTable.size,
        });
      return row!;
    });
  }

  /** Removes the person's own uploads (others' ids are silently ignored). */
  async removeUploads(userId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await withUserTx(userId, (tx) =>
      tx
        .delete(mailUploadsTable)
        .where(and(eq(mailUploadsTable.userId, userId), inArray(mailUploadsTable.id, ids))),
    );
  }

  // ── internals ───────────────────────────────────────────────────────────────

  private async timeZone(tx: Tx, userId: string): Promise<string> {
    const [settings] = await tx
      .select({ timezone: userSettingsTable.timezone })
      .from(userSettingsTable)
      .where(eq(userSettingsTable.userId, userId));
    return settings?.timezone ?? "UTC";
  }

  /** The whole message, base64url, from the form + uploads. Refuses bad input in plain words. */
  private async buildRaw(userId: string, account: Account, input: ComposeFields): Promise<string> {
    const ids = [...new Set(input.attachmentIds)];
    const { user, uploads } = await withUserTx(userId, async (tx) => {
      const [user] = await tx
        .select({ firstName: usersTable.firstName, lastName: usersTable.lastName })
        .from(usersTable)
        .where(eq(usersTable.id, userId));
      const uploads = ids.length
        ? await tx
            .select()
            .from(mailUploadsTable)
            .where(and(eq(mailUploadsTable.userId, userId), inArray(mailUploadsTable.id, ids)))
        : [];
      return { user, uploads };
    });
    if (uploads.length !== ids.length) {
      throw new ValidationError(
        "upload missing",
        "One of the attachments has expired. Remove it and add the file again.",
      );
    }
    const total = uploads.reduce((sum, u) => sum + u.size, 0);
    if (total > ATTACHMENTS_MAX_BYTES) {
      throw new ValidationError(
        "attachments too big",
        `Attachments can add up to ${ATTACHMENTS_MAX_BYTES / MB} MB per email.`,
      );
    }
    const byId = new Map(uploads.map((u) => [u.id, u]));
    const attachments: MimeAttachment[] = ids.map((id) => {
      const u = byId.get(id)!;
      return { filename: u.filename, mimeType: u.mimeType, data: u.data };
    });
    const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ");
    try {
      return toRaw(
        buildMime({
          ...(account.accountEmail ? { from: { name, email: account.accountEmail } } : {}),
          to: input.to,
          cc: input.cc,
          bcc: input.bcc,
          subject: input.subject,
          text: input.body,
          ...(input.threading?.inReplyTo ? { inReplyTo: input.threading.inReplyTo } : {}),
          references: input.threading?.references ?? [],
          attachments,
          // Drafts can be saved before anyone is added; send() checks first.
          requireRecipients: false,
        }),
      );
    } catch (error) {
      if (error instanceof MimeError) throw new ValidationError(error.message, error.message);
      throw error;
    }
  }

  private async writeDraft(
    userId: string,
    gateway: CorsairGateway,
    input: ComposeFields,
    raw: string,
  ): Promise<string> {
    const threadId = input.threading?.threadId;
    if (input.draftId) {
      try {
        return (await gateway.gmail.updateDraft(userId, input.draftId, raw, threadId)).draftId;
      } catch (error) {
        // Gone (sent or deleted in Gmail itself): keep the words in a new draft.
        if (httpStatus(error) !== 404) throw error;
      }
    }
    return (await gateway.gmail.createDraft(userId, raw, threadId)).draftId;
  }

  /** Copies a message's attachments into uploads, up to the per-message limit. */
  private async copyAttachments(
    userId: string,
    gateway: CorsairGateway,
    gmailMessageId: string,
    message: GmailApiMessage,
  ): Promise<{ attachments: Upload[]; leftOut: string[] }> {
    const attachments: Upload[] = [];
    const leftOut: string[] = [];
    let total = 0;
    for (const part of attachmentsOf(message.payload)) {
      if (total + part.size > ATTACHMENTS_MAX_BYTES) {
        leftOut.push(part.filename);
        continue;
      }
      const file = await this.gmail.call(userId, () =>
        gateway.gmail.getAttachment(userId, gmailMessageId, part.partId),
      );
      if (file.data.length === 0 || total + file.data.length > ATTACHMENTS_MAX_BYTES) {
        leftOut.push(part.filename);
        continue;
      }
      total += file.data.length;
      attachments.push(
        await this.saveUpload(userId, {
          filename: part.filename || file.filename || "attachment",
          mimeType: part.mimeType || file.mimeType,
          data: file.data,
        }),
      );
    }
    return { attachments, leftOut };
  }

  private async finish(
    userId: string,
    actionId: string,
    status: "failed",
    error: SendFailure,
  ): Promise<"failed"> {
    await withUserTx(userId, (tx) =>
      tx
        .update(scheduledActionsTable)
        .set({ status, error, finishedAt: new Date() })
        .where(
          and(eq(scheduledActionsTable.id, actionId), eq(scheduledActionsTable.userId, userId)),
        ),
    );
    return status;
  }
}

/** Expired uploads, for everyone (hourly clean-up job; app_system). */
export async function purgeExpiredUploads(now: Date = new Date()): Promise<number> {
  const removed = await withSystemTx((tx) =>
    tx
      .delete(mailUploadsTable)
      .where(lt(mailUploadsTable.expiresAt, now))
      .returning({ id: mailUploadsTable.id }),
  );
  return removed.length;
}

const HISTORY: Record<
  ComposeMode,
  { action: "email_sent" | "email_replied" | "email_forwarded"; verb: string }
> = {
  new: { action: "email_sent", verb: "Sent" },
  reply: { action: "email_replied", verb: "Replied with" },
  replyAll: { action: "email_replied", verb: "Replied with" },
  forward: { action: "email_forwarded", verb: "Forwarded" },
};

function threadingOf(threadId: string, message: GmailApiMessage, fromDraft = false): Threading {
  const h = (name: string) => header(message.payload, name);
  const ids = (value: string | undefined) => (value ?? "").match(/<[^\s<>]+>/g) ?? [];
  // A reply points at the message's own Message-ID; a saved reply draft already has
  // the In-Reply-To and References it was written with.
  const own = fromDraft ? ids(h("In-Reply-To"))[0] : ids(h("Message-ID"))[0];
  const references = [...ids(h("References")), ...(fromDraft || !own ? [] : [own])];
  return {
    threadId,
    inReplyTo: own ?? null,
    references: [...new Set(references)].slice(-50),
  };
}

function validAddresses(list: Address[]): Address[] {
  return list.filter((a) => emailCheck.safeParse(a.email).success);
}

function unique(list: Address[]): Address[] {
  const seen = new Set<string>();
  return list.filter((a) => {
    const key = a.email.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function recipient(a: Address): Recipient {
  return { email: a.email, name: a.name.slice(0, 200) };
}

function display(a: Address): string {
  return a.name ? `${a.name} <${a.email}>` : a.email;
}

function quote(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
}

function formatDate(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone,
    }).format(date);
  } catch {
    return date.toUTCString();
  }
}

function people(emails: string[]): string {
  if (emails.length === 0) return "nobody";
  const [first, ...rest] = emails;
  return rest.length === 0 ? first! : `${first} and ${rest.length} more`;
}

/** Gmail snippets arrive HTML-escaped. */
function decodeEntitiesLite(text: string): string {
  return text
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** Just the name: no folders, no control characters, at most 255 characters. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\x00-\x1f\x7f"]/g, "").trim();
  if (!clean || clean === "." || clean === "..") return "attachment";
  if (clean.length <= 255) return clean;
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 && clean.length - dot <= 16 ? clean.slice(dot) : "";
  return clean.slice(0, 255 - ext.length) + ext;
}

function cleanMimeType(type: string): string {
  const value = type.split(";")[0]!.trim().toLowerCase();
  return /^[\w.+-]+\/[\w.+-]+$/.test(value) && value.length <= 255
    ? value
    : "application/octet-stream";
}
