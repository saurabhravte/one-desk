/**
 * GmailService (T3.1, T3.2 read + quick actions, T2.6 Gmail import; ARCHITECTURE §6).
 *
 * Reads come from our `emails` projection. Gmail is reached only through the Corsair
 * gateway; every action calls Gmail first, then updates the projection and writes
 * history in one transaction. Mail is synced three ways: the first import (job),
 * a quick sync when the inbox opens, and our own actions.
 */
import { and, desc, eq, gt, inArray, lt, or, sql, type SQL, type Tx } from "@repo/database";
import { connectedAccountsTable, emailPriorityTable, emailsTable } from "@repo/database/schema";
import { logger } from "@repo/logger";
import { getCorsair, type CorsairGateway, type GmailApiMessage } from "../clients/corsair";
import type HistoryService from "../history";
import type { UndoPlan } from "../history/model";
import type IntegrationsService from "../integrations";
import { withUserTx } from "../utils/db-context";
import {
  AppError,
  ConflictError,
  IntegrationNotConnectedError,
  UpstreamError,
  ValidationError,
} from "../utils/errors";
import { enqueueJob } from "../utils/jobs";
import { parseMessage, type ParsedMessage } from "./parse";
import type {
  Conversation,
  ListInput,
  ListOutput,
  MailView,
  PriorityLevel,
  SyncOutput,
  SyncState,
  Thread,
} from "./model";

/** First import: the last 90 days, at most 2,000 messages (ARCHITECTURE §6, Q6). */
export const IMPORT_DAYS = 90;
export const IMPORT_MAX_MESSAGES = 2_000;
/** A quick sync looks back this far past the last sync, to catch late arrivals. */
const SYNC_OVERLAP_MS = 60 * 60_000;
/** …and at most this many new messages (the rest arrive with the next sync). */
const SYNC_MAX_NEW = 300;
/** Don't sync again within this window (the inbox, focus and the dashboard all ask). */
export const SYNC_THROTTLE_MS = 60_000;
/** How many of the newest inbox / unread ids we re-check for changes made elsewhere. */
const RECONCILE_WINDOW = 200;
const FETCH_CONCURRENCY = 5;
const PAGE_SIZE = 100;
const DAY_MS = 86_400_000;

type Account = typeof connectedAccountsTable.$inferSelect;
type EmailRow = typeof emailsTable.$inferSelect;

export default class GmailService {
  constructor(
    private readonly history: HistoryService,
    private readonly integrations: IntegrationsService,
    private readonly corsair: () => CorsairGateway | null = getCorsair,
  ) {}

  // ── reading ───────────────────────────────────────────────────────────────

  /** One page of conversations for a view, newest first (cursor pagination). */
  async list(userId: string, input: ListInput): Promise<ListOutput> {
    const view = input.view ?? "inbox";
    const limit = input.limit ?? 50;
    const cursor = decodeCursor(input.cursor);
    return withUserTx(userId, async (tx) => {
      const account = await this.account(tx, userId);
      const where = and(
        eq(emailsTable.userId, userId),
        viewFilter(view),
        input.label ? sql`${input.label} = ANY(${emailsTable.labelIds})` : undefined,
      );
      // Newest message per conversation within the view, with the conversation's size.
      const latest = tx
        .selectDistinctOn([emailsTable.threadId], {
          id: emailsTable.id,
          threadId: emailsTable.threadId,
          fromName: emailsTable.fromName,
          fromEmail: emailsTable.fromEmail,
          subject: emailsTable.subject,
          snippet: emailsTable.snippet,
          receivedAt: emailsTable.receivedAt,
          isStarred: emailsTable.isStarred,
          hasAttachments: emailsTable.hasAttachments,
          labelIds: emailsTable.labelIds,
          messageCount: sql<number>`count(*) over (partition by ${emailsTable.threadId})`.as(
            "message_count",
          ),
          anyUnread:
            sql<boolean>`bool_or(${emailsTable.isUnread}) over (partition by ${emailsTable.threadId})`.as(
              "any_unread",
            ),
          anyStarred:
            sql<boolean>`bool_or(${emailsTable.isStarred}) over (partition by ${emailsTable.threadId})`.as(
              "any_starred",
            ),
          anyAttachment:
            sql<boolean>`bool_or(${emailsTable.hasAttachments}) over (partition by ${emailsTable.threadId})`.as(
              "any_attachment",
            ),
        })
        .from(emailsTable)
        .where(where)
        .orderBy(emailsTable.threadId, desc(emailsTable.receivedAt), desc(emailsTable.id))
        .as("latest");

      const rows = await tx
        .select({
          id: latest.id,
          threadId: latest.threadId,
          fromName: latest.fromName,
          fromEmail: latest.fromEmail,
          subject: latest.subject,
          snippet: latest.snippet,
          receivedAt: latest.receivedAt,
          labelIds: latest.labelIds,
          messageCount: latest.messageCount,
          anyUnread: latest.anyUnread,
          anyStarred: latest.anyStarred,
          anyAttachment: latest.anyAttachment,
          priority: emailPriorityTable.level,
        })
        .from(latest)
        .leftJoin(emailPriorityTable, eq(emailPriorityTable.emailId, latest.id))
        .where(
          cursor
            ? or(
                lt(latest.receivedAt, cursor.receivedAt),
                and(eq(latest.receivedAt, cursor.receivedAt), lt(latest.id, cursor.id)),
              )
            : undefined,
        )
        .orderBy(desc(latest.receivedAt), desc(latest.id))
        .limit(limit + 1);

      const page = rows.slice(0, limit);
      const items: Conversation[] = page.map(({ priority, ...r }) => ({
        id: r.id,
        threadId: r.threadId,
        fromName: r.fromName,
        fromEmail: r.fromEmail,
        subject: r.subject,
        snippet: r.snippet,
        receivedAt: new Date(r.receivedAt).toISOString(),
        isUnread: Boolean(r.anyUnread),
        isStarred: Boolean(r.anyStarred),
        hasAttachments: Boolean(r.anyAttachment),
        labelIds: r.labelIds,
        messageCount: Number(r.messageCount),
        priority: (priority as PriorityLevel | null) ?? null,
      }));
      const last = page[page.length - 1];
      return {
        items,
        nextCursor:
          rows.length > limit && last ? encodeCursor(new Date(last.receivedAt), last.id) : null,
        sync: syncState(account),
      };
    });
  }

  /**
   * A whole conversation, fresh from Gmail (bodies and attachments), saved to the
   * projection on the way. If Gmail can't be reached, what OneDesk has saved.
   */
  async thread(userId: string, threadId: string): Promise<Thread> {
    const { account, gateway } = await this.requireGmail(userId);
    let fresh: ParsedMessage[] | null = null;
    try {
      const messages = await gateway.gmail.getThread(userId, threadId);
      fresh = messages.flatMap((m) => parseMessage(m, true) ?? []);
    } catch (error) {
      const mapped = await this.integrations.translateCorsairError(userId, "gmail", error);
      if (mapped !== error) throw mapped;
      logger.warn("Gmail thread fetch failed; showing saved copy", { error: errorName(error) });
    }

    return withUserTx(userId, async (tx) => {
      if (fresh?.length) await this.upsert(tx, userId, account.id, fresh);
      const rows = await tx
        .select()
        .from(emailsTable)
        .where(and(eq(emailsTable.userId, userId), eq(emailsTable.threadId, threadId)))
        .orderBy(emailsTable.receivedAt, emailsTable.id);
      if (rows.length === 0) throw new ThreadNotFoundError();
      const [priority] = await tx
        .select({ level: emailPriorityTable.level })
        .from(emailPriorityTable)
        .where(eq(emailPriorityTable.emailId, rows[rows.length - 1]!.id));
      const attachments = new Map((fresh ?? []).map((m) => [m.externalId, m.attachments]));
      const newest = rows[rows.length - 1]!;
      return {
        threadId,
        subject: newest.subject || rows[0]!.subject,
        isStarred: rows.some((r) => r.isStarred),
        isArchived: rows.every((r) => r.isArchived),
        isTrashed: rows.every((r) => r.isTrashed),
        isUnread: rows.some((r) => r.isUnread),
        labelIds: [...new Set(rows.flatMap((r) => r.labelIds))],
        priority: (priority?.level as PriorityLevel | undefined) ?? null,
        offline: fresh === null,
        messages: rows.map((r) => ({
          id: r.id,
          externalId: r.externalId,
          fromName: r.fromName,
          fromEmail: r.fromEmail,
          to: r.toRecipients,
          cc: r.cc,
          receivedAt: r.receivedAt.toISOString(),
          bodyText: r.bodyText ?? r.snippet,
          isUnread: r.isUnread,
          attachments: attachments.get(r.externalId) ?? [],
        })),
      };
    });
  }

  /** The person's own Gmail labels (for the label menu), sorted by name. */
  async labels(userId: string): Promise<{ id: string; name: string; unread: number }[]> {
    const { gateway } = await this.requireGmail(userId);
    const labels = await this.call(userId, () => gateway.gmail.listLabels(userId));
    return labels
      .filter((l) => l.type === "user" && l.id && l.name)
      .map((l) => ({ id: l.id!, name: l.name!, unread: l.messagesUnread ?? 0 }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  // ── syncing ───────────────────────────────────────────────────────────────

  /**
   * Brings the projection up to date (inbox open / window focus). Throttled. Starts the
   * full import in the background if it never finished; meanwhile fetches the newest
   * messages so the inbox isn't empty.
   */
  async sync(userId: string, now: Date = new Date(), force = false): Promise<SyncOutput> {
    const gateway = this.corsair();
    const account = await withUserTx(userId, (tx) => this.account(tx, userId));
    if (!gateway || !account || account.status !== "connected") {
      return { changed: 0, importStarted: false, sync: syncState(account) };
    }
    if (
      !force &&
      account.lastSyncedAt &&
      now.getTime() - account.lastSyncedAt.getTime() < SYNC_THROTTLE_MS
    ) {
      return { changed: 0, importStarted: false, sync: syncState(account) };
    }

    let importStarted = false;
    if (!account.backfilledAt) {
      await enqueueJob("gmail-import", { userId }, { singletonKey: `gmail-import:${userId}` });
      importStarted = true;
    }
    const since = account.lastSyncedAt
      ? new Date(account.lastSyncedAt.getTime() - SYNC_OVERLAP_MS)
      : new Date(now.getTime() - 2 * DAY_MS);

    let changed = 0;
    await this.call(userId, async () => {
      changed += await this.fetchNew(userId, account, gateway, since, SYNC_MAX_NEW);
      changed += await this.reconcile(userId, gateway);
    });
    if (changed > 0) await queueSorting(userId);
    const updated = await withUserTx(userId, async (tx) => {
      const [row] = await tx
        .update(connectedAccountsTable)
        .set({ lastSyncedAt: now })
        .where(eq(connectedAccountsTable.id, account.id))
        .returning();
      return row ?? account;
    });
    return { changed, importStarted, sync: syncState(updated) };
  }

  /**
   * First import (job `gmail-import`, T2.6): the last 90 days, at most 2,000 messages,
   * headers only; bodies load when a thread is opened. Safe to run again.
   */
  async importMail(userId: string, now: Date = new Date()): Promise<{ imported: number }> {
    const gateway = this.corsair();
    const account = await withUserTx(userId, (tx) => this.account(tx, userId));
    if (!gateway || !account || account.status !== "connected") return { imported: 0 };
    const since = new Date(now.getTime() - IMPORT_DAYS * DAY_MS);
    const imported = await this.call(userId, () =>
      this.fetchNew(userId, account, gateway, since, IMPORT_MAX_MESSAGES),
    );
    await withUserTx(userId, (tx) =>
      tx
        .update(connectedAccountsTable)
        .set({ backfilledAt: now, lastSyncedAt: now })
        .where(eq(connectedAccountsTable.id, account.id)),
    );
    logger.info("Gmail import finished", { imported });
    if (imported > 0) await queueSorting(userId);
    return { imported };
  }

  /** Saves messages OneDesk sent, so they show in Sent right away (compose). */
  async saveMessages(userId: string, accountId: string, messages: ParsedMessage[]) {
    await withUserTx(userId, (tx) => this.upsert(tx, userId, accountId, messages));
  }

  /** A new Gmail label (the label menu's "New label"). */
  async createLabel(
    userId: string,
    name: string,
  ): Promise<{ id: string; name: string; unread: number }> {
    const { gateway } = await this.requireGmail(userId);
    try {
      const label = await this.call(userId, () => gateway.gmail.createLabel(userId, name));
      if (!label.id) throw new UpstreamError("Gmail");
      return { id: label.id, name: label.name ?? name, unread: 0 };
    } catch (error) {
      if (error instanceof UpstreamError && httpStatus(error.cause) === 409) {
        throw new ConflictError("label exists", "You already have a label with that name.");
      }
      throw error;
    }
  }

  /** Removes OneDesk's copies of someone's mail (Gmail disconnected, D82). */
  async forget(tx: Tx, userId: string): Promise<void> {
    await tx.delete(emailsTable).where(eq(emailsTable.userId, userId));
  }

  // ── actions on conversations ───────────────────────────────────────────────

  archive(userId: string, threadIds: string[]) {
    return this.relabel(userId, threadIds, {
      gmail: { add: [], remove: ["INBOX"] },
      only: (r) => r.labelIds.includes("INBOX"),
      history: { action: "email_archived", verb: "Archived", inverse: "unarchive" },
    });
  }

  unarchive(userId: string, threadIds: string[]) {
    return this.relabel(userId, threadIds, {
      gmail: { add: ["INBOX"], remove: [] },
      only: (r) => !r.isTrashed && !r.labelIds.includes("INBOX") && !isSentOnly(r),
      history: { action: "email_unarchived", verb: "Moved back to the inbox", inverse: "archive" },
    });
  }

  markRead(userId: string, threadIds: string[], read: boolean, auto = false) {
    return this.relabel(userId, threadIds, {
      // Gmail marks every message read, but only the newest one unread.
      gmail: read ? { add: [], remove: ["UNREAD"] } : { add: ["UNREAD"], remove: [] },
      only: read ? (r) => r.isUnread : undefined,
      newestOnly: !read,
      history: auto
        ? null
        : {
            action: "email_read_changed",
            verb: read ? "Marked as read" : "Marked as unread",
            inverse: read ? "markUnread" : "markRead",
          },
    });
  }

  star(userId: string, threadIds: string[], starred: boolean) {
    return this.relabel(userId, threadIds, {
      gmail: starred ? { add: ["STARRED"], remove: [] } : { add: [], remove: ["STARRED"] },
      only: starred ? undefined : (r) => r.isStarred,
      newestOnly: starred,
      history: {
        action: starred ? "email_labeled" : "email_unlabeled",
        verb: starred ? "Starred" : "Removed the star from",
        label: "STARRED",
        inverse: starred ? "unstar" : "star",
      },
    });
  }

  setLabel(userId: string, threadIds: string[], labelId: string, on: boolean) {
    if (["INBOX", "UNREAD", "STARRED", "TRASH", "SPAM", "DRAFT", "SENT"].includes(labelId)) {
      throw new ValidationError("system label", "Use the matching action for that.");
    }
    return this.relabel(userId, threadIds, {
      gmail: on ? { add: [labelId], remove: [] } : { add: [], remove: [labelId] },
      only: on ? (r) => !r.labelIds.includes(labelId) : (r) => r.labelIds.includes(labelId),
      history: {
        action: on ? "email_labeled" : "email_unlabeled",
        verb: on ? "Labelled" : "Removed a label from",
        label: labelId,
        inverse: on ? "labelOff" : "labelOn",
      },
    });
  }

  async trash(userId: string, threadIds: string[]) {
    return this.moveToTrash(userId, threadIds, true);
  }

  async restore(userId: string, threadIds: string[]) {
    return this.moveToTrash(userId, threadIds, false);
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private async account(tx: Tx, userId: string): Promise<Account | undefined> {
    const [account] = await tx
      .select()
      .from(connectedAccountsTable)
      .where(
        and(
          eq(connectedAccountsTable.userId, userId),
          eq(connectedAccountsTable.provider, "gmail"),
        ),
      );
    return account;
  }

  /** Gmail's connection and the gateway, or "Connect Gmail first". Also used by compose. */
  async requireGmail(userId: string): Promise<{ account: Account; gateway: CorsairGateway }> {
    const gateway = this.corsair();
    const account = await withUserTx(userId, (tx) => this.account(tx, userId));
    if (
      !gateway ||
      !account ||
      (account.status !== "connected" && account.status !== "needs_reconnect")
    ) {
      throw new IntegrationNotConnectedError("Gmail");
    }
    return { account, gateway };
  }

  /** Runs Gmail calls, turning Corsair's errors into ours. Also used by compose. */
  async call<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof AppError) throw error;
      const mapped = await this.integrations.translateCorsairError(userId, "gmail", error);
      if (mapped !== error) throw mapped;
      logger.error("Gmail call failed", { error: errorName(error) });
      throw new UpstreamError("Gmail", { cause: error });
    }
  }

  /** Lists messages newer than `since`, fetches the ones we don't have, saves them. */
  private async fetchNew(
    userId: string,
    account: Account,
    gateway: CorsairGateway,
    since: Date,
    max: number,
  ): Promise<number> {
    const ids: string[] = [];
    let pageToken: string | undefined;
    do {
      const page = await gateway.gmail.listMessageIds(userId, {
        // Drafts are listed by Gmail but aren't mail to show (compose handles them).
        q: `after:${Math.floor(since.getTime() / 1000)} -in:drafts`,
        maxResults: Math.min(PAGE_SIZE, max - ids.length),
        ...(pageToken ? { pageToken } : {}),
      });
      ids.push(...page.ids.map((m) => m.id));
      pageToken = page.nextPageToken ?? undefined;
    } while (pageToken && ids.length < max);

    let saved = 0;
    for (let i = 0; i < ids.length; i += PAGE_SIZE) {
      const batch = ids.slice(i, i + PAGE_SIZE);
      const known = await withUserTx(userId, (tx) =>
        tx
          .select({ externalId: emailsTable.externalId })
          .from(emailsTable)
          .where(and(eq(emailsTable.userId, userId), inArray(emailsTable.externalId, batch))),
      );
      const have = new Set(known.map((k) => k.externalId));
      const missing = batch.filter((id) => !have.has(id));
      const messages = await mapLimit(missing, FETCH_CONCURRENCY, (id) =>
        gateway.gmail.getMessage(userId, id, "metadata"),
      );
      const parsed = messages.flatMap((m) => parseMessage(m, false) ?? []);
      if (parsed.length) {
        await withUserTx(userId, (tx) => this.upsert(tx, userId, account.id, parsed));
        saved += parsed.length;
      }
    }
    return saved;
  }

  /**
   * Catches changes made in Gmail itself (archived or read elsewhere) for the newest
   * inbox / unread messages, without fetching each message.
   */
  private async reconcile(userId: string, gateway: CorsairGateway): Promise<number> {
    const [inbox, unread] = await Promise.all([
      gateway.gmail.listMessageIds(userId, { labelIds: ["INBOX"], maxResults: RECONCILE_WINDOW }),
      gateway.gmail.listMessageIds(userId, { labelIds: ["UNREAD"], maxResults: RECONCILE_WINDOW }),
    ]);
    const inboxIds = inbox.ids.map((m) => m.id);
    const unreadIds = unread.ids.map((m) => m.id);
    return withUserTx(userId, async (tx) => {
      let changed = 0;
      // Oldest message the inbox page covers: anything newer we think is in the inbox but
      // Gmail didn't list has left the inbox.
      const window = await windowStart(tx, userId, inboxIds, inbox.nextPageToken === null);
      const back = await tx
        .update(emailsTable)
        .set({
          isArchived: false,
          labelIds: sql`array(select distinct unnest(${emailsTable.labelIds} || array['INBOX']))`,
        })
        .where(
          and(
            eq(emailsTable.userId, userId),
            eq(emailsTable.isArchived, true),
            inArrayOrFalse(emailsTable.externalId, inboxIds),
          ),
        )
        .returning({ id: emailsTable.id });
      changed += back.length;
      if (window) {
        const gone = await tx
          .update(emailsTable)
          .set({ isArchived: true, labelIds: sql`array_remove(${emailsTable.labelIds}, 'INBOX')` })
          .where(
            and(
              eq(emailsTable.userId, userId),
              eq(emailsTable.isArchived, false),
              gt(emailsTable.receivedAt, window),
              notInArrayOrTrue(emailsTable.externalId, inboxIds),
            ),
          )
          .returning({ id: emailsTable.id });
        changed += gone.length;
      }
      const readWindow = await windowStart(tx, userId, unreadIds, unread.nextPageToken === null);
      const nowUnread = await tx
        .update(emailsTable)
        .set({ isUnread: true })
        .where(
          and(
            eq(emailsTable.userId, userId),
            eq(emailsTable.isUnread, false),
            inArrayOrFalse(emailsTable.externalId, unreadIds),
          ),
        )
        .returning({ id: emailsTable.id });
      changed += nowUnread.length;
      if (readWindow) {
        const nowRead = await tx
          .update(emailsTable)
          .set({ isUnread: false, labelIds: sql`array_remove(${emailsTable.labelIds}, 'UNREAD')` })
          .where(
            and(
              eq(emailsTable.userId, userId),
              eq(emailsTable.isUnread, true),
              gt(emailsTable.receivedAt, readWindow),
              notInArrayOrTrue(emailsTable.externalId, unreadIds),
            ),
          )
          .returning({ id: emailsTable.id });
        changed += nowRead.length;
      }
      return changed;
    });
  }

  /** Inserts or refreshes messages. Never overwrites a known body with "unknown". */
  private async upsert(
    tx: Tx,
    userId: string,
    accountId: string,
    messages: ParsedMessage[],
  ): Promise<void> {
    if (messages.length === 0) return;
    const values = messages.map((m) => ({
      userId,
      connectedAccountId: accountId,
      externalId: m.externalId,
      threadId: m.threadId,
      fromName: m.fromName,
      fromEmail: m.fromEmail,
      toRecipients: m.toRecipients,
      cc: m.cc,
      subject: m.subject,
      snippet: m.snippet,
      bodyText: m.bodyText,
      labelIds: m.labelIds,
      isUnread: m.isUnread,
      isStarred: m.isStarred,
      isArchived: m.isArchived,
      isTrashed: m.isTrashed,
      hasAttachments: m.hasAttachments,
      receivedAt: m.receivedAt,
    }));
    await tx
      .insert(emailsTable)
      .values(values)
      .onConflictDoUpdate({
        target: [emailsTable.userId, emailsTable.externalId],
        set: {
          threadId: sql`excluded.thread_id`,
          fromName: sql`excluded.from_name`,
          fromEmail: sql`excluded.from_email`,
          toRecipients: sql`excluded.to_recipients`,
          cc: sql`excluded.cc`,
          subject: sql`excluded.subject`,
          snippet: sql`excluded.snippet`,
          bodyText: sql`coalesce(excluded.body_text, ${emailsTable.bodyText})`,
          labelIds: sql`excluded.label_ids`,
          isUnread: sql`excluded.is_unread`,
          isStarred: sql`excluded.is_starred`,
          isArchived: sql`excluded.is_archived`,
          isTrashed: sql`excluded.is_trashed`,
          hasAttachments: sql`excluded.has_attachments`,
          receivedAt: sql`excluded.received_at`,
        },
      });
  }

  /** Messages of these conversations (own rows only, via RLS and the user filter). */
  private messagesOf(tx: Tx, userId: string, threadIds: string[]): Promise<EmailRow[]> {
    return tx
      .select()
      .from(emailsTable)
      .where(and(eq(emailsTable.userId, userId), inArray(emailsTable.threadId, threadIds)))
      .orderBy(emailsTable.threadId, desc(emailsTable.receivedAt));
  }

  /**
   * Shared shape of every label action: pick the affected messages, change them in Gmail,
   * then update the projection + history in one transaction.
   */
  private async relabel(
    userId: string,
    threadIds: string[],
    plan: {
      gmail: { add: string[]; remove: string[] };
      only?: ((row: EmailRow) => boolean) | undefined;
      newestOnly?: boolean;
      history: {
        action: HistoryAction;
        verb: string;
        label?: string;
        /** What History's Undo runs (history/undo.ts). */
        inverse: MailInverse;
      } | null;
    },
  ): Promise<{ count: number }> {
    const { gateway } = await this.requireGmail(userId);
    const unique = [...new Set(threadIds)];
    const rows = await withUserTx(userId, (tx) => this.messagesOf(tx, userId, unique));
    let targets = rows;
    if (plan.newestOnly) {
      const seen = new Set<string>();
      targets = rows.filter((r) => (seen.has(r.threadId) ? false : (seen.add(r.threadId), true)));
    }
    if (plan.only) targets = targets.filter(plan.only);
    const threads = new Set(targets.map((r) => r.threadId));
    if (targets.length === 0) return { count: 0 };

    await this.call(userId, () =>
      gateway.gmail.modifyMessages(
        userId,
        targets.map((r) => r.externalId),
        plan.gmail.add,
        plan.gmail.remove,
      ),
    );

    await withUserTx(userId, async (tx) => {
      const ids = targets.map((r) => r.id);
      let labels: SQL = sql`${emailsTable.labelIds}`;
      for (const l of plan.gmail.remove) labels = sql`array_remove(${labels}, ${l})`;
      for (const l of plan.gmail.add)
        labels = sql`array(select distinct unnest(${labels} || array[${l}]::text[]))`;
      await tx
        .update(emailsTable)
        .set({
          labelIds: labels,
          ...flagChanges(plan.gmail),
        })
        .where(and(eq(emailsTable.userId, userId), inArray(emailsTable.id, ids)));
      if (plan.history) {
        await this.history.log(tx, userId, {
          action: plan.history.action,
          source: "user",
          summary: `${plan.history.verb} ${conversations(threads.size)}`,
          entityType: "email_thread",
          ...(threads.size === 1 ? { entityId: [...threads][0]! } : {}),
          metadata: {
            threads: threads.size,
            messages: targets.length,
            ...(plan.history.label ? { label: plan.history.label } : {}),
          },
          undoable: true,
          undoPayload: {
            threadIds: [...threads],
            inverse: plan.history.inverse,
            ...(plan.history.inverse === "labelOn" || plan.history.inverse === "labelOff"
              ? { labelId: plan.history.label }
              : {}),
          },
        });
      }
    });
    return { count: threads.size };
  }

  private async moveToTrash(
    userId: string,
    threadIds: string[],
    toTrash: boolean,
  ): Promise<{ count: number }> {
    const { gateway } = await this.requireGmail(userId);
    const unique = [...new Set(threadIds)];
    const rows = await withUserTx(userId, (tx) => this.messagesOf(tx, userId, unique));
    const threads = [
      ...new Set(rows.filter((r) => r.isTrashed !== toTrash).map((r) => r.threadId)),
    ];
    if (threads.length === 0) return { count: 0 };
    await this.call(userId, async () => {
      for (const id of threads) {
        if (toTrash) await gateway.gmail.trashThread(userId, id);
        else await gateway.gmail.untrashThread(userId, id);
      }
    });
    await withUserTx(userId, async (tx) => {
      await tx
        .update(emailsTable)
        .set(
          toTrash
            ? {
                isTrashed: true,
                isArchived: true,
                labelIds: sql`array(select distinct unnest(array_remove(${emailsTable.labelIds}, 'INBOX') || array['TRASH']))`,
              }
            : {
                isTrashed: false,
                isArchived: false,
                labelIds: sql`array(select distinct unnest(array_remove(${emailsTable.labelIds}, 'TRASH') || array['INBOX']))`,
              },
        )
        .where(and(eq(emailsTable.userId, userId), inArray(emailsTable.threadId, threads)));
      await this.history.log(tx, userId, {
        action: toTrash ? "email_trashed" : "email_restored",
        source: "user",
        summary: `${toTrash ? "Moved to trash" : "Restored from trash"}: ${conversations(threads.length)}`,
        entityType: "email_thread",
        ...(threads.length === 1 ? { entityId: threads[0]! } : {}),
        metadata: { threads: threads.length },
        undoable: true,
        undoPayload: { threadIds: threads, inverse: toTrash ? "restore" : "trash" },
      });
    });
    return { count: threads.length };
  }
}

type HistoryAction = Parameters<HistoryService["log"]>[2]["action"];
type MailInverse = Extract<UndoPlan, { threadIds: string[] }>["inverse"];

/** New mail gets sorted by priority in the background (T5.2); one job per person at a time. */
async function queueSorting(userId: string): Promise<void> {
  await enqueueJob("classify-mail", { userId }, { singletonKey: `classify-mail:${userId}` });
}

export class ThreadNotFoundError extends AppError {
  readonly code = "NOT_FOUND";
  constructor() {
    super("thread not found", "That conversation isn't in your mail any more.");
  }
}

function viewFilter(view: MailView): SQL | undefined {
  const t = emailsTable;
  const notTrash = eq(t.isTrashed, false);
  switch (view) {
    case "inbox":
      return and(eq(t.isArchived, false), notTrash);
    case "unread":
      return and(eq(t.isArchived, false), notTrash, eq(t.isUnread, true));
    case "starred":
      return and(eq(t.isStarred, true), notTrash);
    case "urgent":
    case "important":
      return and(
        eq(t.isArchived, false),
        notTrash,
        sql`exists (select 1 from ${emailPriorityTable} p where p.email_id = ${t.id} and p.level = ${view})`,
      );
    case "sent":
      return and(sql`'SENT' = ANY(${t.labelIds})`, notTrash);
    case "archive":
      return and(eq(t.isArchived, true), notTrash, sql`NOT ('SENT' = ANY(${t.labelIds}))`);
    case "trash":
      return eq(t.isTrashed, true);
  }
}

function flagChanges(change: { add: string[]; remove: string[] }) {
  const flags: Partial<Record<"isUnread" | "isStarred" | "isArchived", boolean>> = {};
  for (const [label, key] of [
    ["UNREAD", "isUnread"],
    ["STARRED", "isStarred"],
  ] as const) {
    if (change.add.includes(label)) flags[key] = true;
    if (change.remove.includes(label)) flags[key] = false;
  }
  if (change.add.includes("INBOX")) flags.isArchived = false;
  if (change.remove.includes("INBOX")) flags.isArchived = true;
  return flags;
}

function isSentOnly(row: EmailRow): boolean {
  return row.labelIds.includes("SENT") && !row.labelIds.includes("INBOX");
}

function conversations(n: number): string {
  return n === 1 ? "1 conversation" : `${n} conversations`;
}

function syncState(account: Account | undefined): SyncState {
  const connected = account?.status === "connected" || account?.status === "needs_reconnect";
  return {
    connected,
    importing: connected && !account?.backfilledAt,
    lastSyncedAt: account?.lastSyncedAt?.toISOString() ?? null,
  };
}

/** Cursor = base64url("<ISO time>|<uuid>"). Garbage in → first page. */
export function encodeCursor(receivedAt: Date, id: string): string {
  return Buffer.from(`${receivedAt.toISOString()}|${id}`, "utf8").toString("base64url");
}

export function decodeCursor(cursor: string | undefined): { receivedAt: Date; id: string } | null {
  if (!cursor) return null;
  try {
    const [time, id] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
    const receivedAt = new Date(time ?? "");
    if (Number.isNaN(receivedAt.getTime()) || !/^[0-9a-f-]{36}$/i.test(id ?? "")) return null;
    return { receivedAt, id: id! };
  } catch {
    return null;
  }
}

/** Oldest received_at among the given ids (null when the list covers everything or is empty). */
async function windowStart(
  tx: Tx,
  userId: string,
  ids: string[],
  complete: boolean,
): Promise<Date | null> {
  if (complete || ids.length === 0) return complete ? new Date(0) : null;
  const [row] = await tx
    .select({ oldest: sql<string | null>`min(${emailsTable.receivedAt})` })
    .from(emailsTable)
    .where(and(eq(emailsTable.userId, userId), inArray(emailsTable.externalId, ids)));
  return row?.oldest ? new Date(row.oldest) : null;
}

function inArrayOrFalse(column: typeof emailsTable.externalId, ids: string[]): SQL {
  return ids.length ? inArray(column, ids) : sql`false`;
}

function notInArrayOrTrue(column: typeof emailsTable.externalId, ids: string[]): SQL {
  return ids.length ? sql`${column} <> ALL(${sql.param(ids)}::text[])` : sql`true`;
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    }),
  );
  return out;
}

/** The HTTP status a Gmail/Corsair error carries, if any. */
export function httpStatus(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

export type { GmailApiMessage };
