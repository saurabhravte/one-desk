/**
 * Corsair: the ONLY file that imports `corsair` or `@corsair-dev/*` (RULES §1,
 * ARCHITECTURE §5). Everything else talks to the narrow `CorsairGateway` below, so
 * services stay testable and a Corsair upgrade touches one file.
 *
 * Choices (MEMORY D36–D40, D75):
 * - tenant id = our users.id; multiTenancy on, so every call goes through withTenant;
 * - its own `app_corsair` pool (CORSAIR_DATABASE_URL), same database;
 * - encryptDataAtRest on (we read our own projection, not Corsair's JSON);
 * - Hub tunnel off (one ngrok tunnel in development), workflow execution off;
 * - Hub sends people back to the web app's /app/integrations/return page (D75);
 * - plugins in `cautious` mode, so actions people start themselves (Archive, Mark
 *   read, …) run; anything the AI assistant does goes through `runAsAgent`, which
 *   tightens to `strict` (writes need approval, destructive denied). Corsair always
 *   keeps the stricter of the two modes (D80);
 * - one override: `drafts.delete` (destructive) is allowed, for the Discard button.
 *   Under `runAsAgent` Corsair combines it with strict's "deny" and keeps the
 *   stricter, so the assistant still can't delete drafts (D83);
 * - an assistant write that strict mode holds is stored by Corsair in
 *   `corsair_permissions`; OneDesk shows it as a preview card, and on approval marks
 *   the record approved and runs it with `executePermission` (ApprovalGateway, D94);
 * - a file sink keeps attachments over Corsair's 700 KB inline limit in memory for
 *   the moment it takes to read them (forwarding, reopening a draft).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { logger } from "@repo/logger";
import { randomUUID } from "node:crypto";
import { and, eq, getCorsairPool, systemDb } from "@repo/database";
import { corsairPermissionsTable } from "@repo/database/schema";
import {
  AuthMissingError,
  ReconnectRequiredError,
  createCorsair,
  executePermission,
  runWithMode,
  toExpressHandler,
  type ExpressHandler,
} from "corsair";
import { github } from "@corsair-dev/github";
import { gmail } from "@corsair-dev/gmail";
import { googlecalendar } from "@corsair-dev/googlecalendar";
import { googledocs } from "@corsair-dev/googledocs";
import { googledrive } from "@corsair-dev/googledrive";
import { googlemeet } from "@corsair-dev/googlemeet";
import { googlesheets } from "@corsair-dev/googlesheets";
import { jira } from "@corsair-dev/jira";
import { slack } from "@corsair-dev/slack";
import { FILE_OUTPUT_MAX_BYTES, setFileSink, type FileOutput } from "corsair/http";
import { env } from "../env";

/** Corsair plugin ids we register. */
export const CORSAIR_PLUGIN_IDS = [
  "gmail",
  "googlecalendar",
  "googledrive",
  "googlesheets",
  "googledocs",
  "googlemeet",
  "slack",
  "github",
  "jira",
] as const;
export type CorsairPluginId = (typeof CORSAIR_PLUGIN_IDS)[number];
/** The Phase 6 apps, reached through the generic AppsGateway. */
export type AppPluginId = Exclude<CorsairPluginId, "gmail" | "googlecalendar">;

/** Where one app stands for a person, as Corsair reports it. */
export type CorsairConnectionState = "connected" | "missing_credentials" | "not_connected";

/** A Gmail message as the API returns it (the parts we use). */
export type GmailApiMessage = {
  id?: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailApiPart;
};
export type GmailApiPart = {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: { name?: string; value?: string }[];
  body?: { attachmentId?: string; size?: number; data?: string };
  parts?: GmailApiPart[];
};
/** A draft as Gmail knows it. */
export type GmailDraftRef = { draftId: string; messageId: string; threadId: string | null };
/** A downloaded attachment. */
export type GmailFile = { data: Buffer; mimeType: string; filename: string };

export type GmailApiLabel = {
  id?: string;
  name?: string;
  type?: "system" | "user";
  messagesUnread?: number;
  color?: { textColor?: string; backgroundColor?: string };
};

/** Gmail through Corsair, for one person (tenant). Reads and the person's own actions. */
export interface GmailGateway {
  listMessageIds(
    tenantId: string,
    options: { q?: string; labelIds?: string[]; maxResults?: number; pageToken?: string },
  ): Promise<{ ids: { id: string; threadId: string }[]; nextPageToken: string | null }>;
  /**
   * `metadata`: headers + labels + snippet (imports; `headers` picks which, default
   * GMAIL_METADATA_HEADERS); `full`: with the body (thread view).
   */
  getMessage(
    tenantId: string,
    id: string,
    format: "metadata" | "full",
    headers?: string[],
  ): Promise<GmailApiMessage>;
  getThread(tenantId: string, threadId: string): Promise<GmailApiMessage[]>;
  /** Adds/removes labels on up to 1,000 messages in one call. */
  modifyMessages(tenantId: string, ids: string[], add: string[], remove: string[]): Promise<void>;
  trashMessage(tenantId: string, id: string): Promise<void>;
  untrashMessage(tenantId: string, id: string): Promise<void>;
  trashThread(tenantId: string, threadId: string): Promise<void>;
  untrashThread(tenantId: string, threadId: string): Promise<void>;
  listLabels(tenantId: string): Promise<GmailApiLabel[]>;
  createLabel(tenantId: string, name: string): Promise<GmailApiLabel>;
  listDrafts(
    tenantId: string,
    options: { maxResults: number; pageToken?: string },
  ): Promise<{ drafts: { draftId: string; messageId: string }[]; nextPageToken: string | null }>;
  getDraft(
    tenantId: string,
    draftId: string,
    format: "metadata" | "full",
  ): Promise<{ draftId: string; message: GmailApiMessage }>;
  /** `raw` is the whole message, base64url (utils/mime.ts). */
  createDraft(tenantId: string, raw: string, threadId?: string): Promise<GmailDraftRef>;
  updateDraft(
    tenantId: string,
    draftId: string,
    raw: string,
    threadId?: string,
  ): Promise<GmailDraftRef>;
  deleteDraft(tenantId: string, draftId: string): Promise<void>;
  /** Sends the draft as it is in Gmail; the draft is gone afterwards. */
  sendDraft(tenantId: string, draftId: string): Promise<{ id: string; threadId: string }>;
  getAttachment(tenantId: string, messageId: string, partId: string): Promise<GmailFile>;
}

/** A Google Calendar event as the API returns it (the parts we use). */
export type CalendarApiEvent = {
  id?: string;
  status?: "confirmed" | "tentative" | "cancelled";
  htmlLink?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: { date?: string; dateTime?: string; timeZone?: string };
  end?: { date?: string; dateTime?: string; timeZone?: string };
  recurringEventId?: string;
  recurrence?: string[];
  attendees?: {
    email?: string;
    displayName?: string;
    organizer?: boolean;
    self?: boolean;
    optional?: boolean;
    resource?: boolean;
    responseStatus?: "needsAction" | "declined" | "tentative" | "accepted";
  }[];
  organizer?: { email?: string; self?: boolean };
  hangoutLink?: string;
  conferenceData?: {
    entryPoints?: { entryPointType?: string; uri?: string }[];
    createRequest?: { requestId?: string; conferenceSolutionKey?: { type?: string } };
  } | null;
  eventType?: string;
  etag?: string;
  /** Other fields Google keeps (reminders, colour, …) pass through untouched. */
  [key: string]: unknown;
};

/** Who Google emails about a change: everyone on the event, or nobody. */
export type SendUpdates = "all" | "none";

/** Google Calendar through Corsair, for one person (tenant): the primary calendar. */
export interface CalendarGateway {
  /**
   * One page of events overlapping [timeMin, timeMax), recurring events as their
   * single occurrences, in start order.
   */
  listEvents(
    tenantId: string,
    options: { timeMin: string; timeMax: string; pageToken?: string; maxResults?: number },
  ): Promise<{ items: CalendarApiEvent[]; nextPageToken: string | null }>;
  /** The whole event as Google keeps it (for a full update that loses nothing). */
  getEvent(tenantId: string, eventId: string): Promise<CalendarApiEvent>;
  /**
   * Creates an event. Corsair's create sends no query parameters, so Google emails
   * nobody and ignores a Meet request here: add guests and Meet with `updateEvent`.
   */
  createEvent(tenantId: string, event: CalendarApiEvent): Promise<CalendarApiEvent>;
  /**
   * Replaces the event (PUT). `conferenceDataVersion: 1` applies `conferenceData` (a
   * Meet request, or removing it); leave it out to keep the conference as it is.
   */
  updateEvent(
    tenantId: string,
    eventId: string,
    event: CalendarApiEvent,
    options: { sendUpdates: SendUpdates; conferenceDataVersion?: 1 },
  ): Promise<CalendarApiEvent>;
  deleteEvent(
    tenantId: string,
    eventId: string,
    options: { sendUpdates: SendUpdates },
  ): Promise<void>;
}

/** Headers the import asks Gmail for (format "metadata"). */
export const GMAIL_METADATA_HEADERS = ["From", "To", "Cc", "Subject", "Date"];

/**
 * Runs Corsair calls made on behalf of the AI assistant (Phase 5): every plugin is
 * tightened to `strict` for the duration, whatever the plugin's own mode.
 */
export function runAsAgent<T>(fn: () => T): T {
  return agentContext.run(true, () => runWithMode("strict", fn));
}

const agentContext = new AsyncLocalStorage<boolean>();

/** True inside `runAsAgent` (the test fakes use it to hold writes like Corsair does). */
export function isAgentContext(): boolean {
  return agentContext.getStore() === true;
}

/** Everything the rest of the code may ask of Corsair. */
export interface CorsairGateway {
  gmail: GmailGateway;
  calendar: CalendarGateway;
  connectionStatus(
    tenantId: string,
  ): Promise<Partial<Record<CorsairPluginId, CorsairConnectionState>>>;
  createConnectLink(
    tenantId: string,
    plugin: CorsairPluginId,
  ): Promise<{ connectUrl: string; expiresAt: string | null }>;
  /** Removes the stored credentials. Google's grant stays until the person removes it there. */
  disconnect(tenantId: string, plugin: CorsairPluginId): Promise<{ disconnected: boolean }>;
  /** The connected address, when the plugin stores one (Gmail does; Calendar doesn't). */
  accountEmail(tenantId: string, plugin: CorsairPluginId): Promise<string | null>;
  /** Express handler for Hub delivery (POST on the mount path, raw JSON body). */
  deliveryHandler(): ExpressHandler;
}

/** The address the Hub sends people back to after connecting (D75, was Q18). */
export function connectReturnUrl(webUrl: string = env.WEB_URL): string {
  return `${new URL(webUrl).origin}/app/integrations/return`;
}

/** Hub delivery mount path in apps/api (T2.2). */
export const CORSAIR_DELIVERY_PATH = "/api/corsair";

/** Where a held assistant action is reviewed: OneDesk's assistant page. */
export function approvalBaseUrl(webUrl: string = env.WEB_URL): string {
  return `${new URL(webUrl).origin}/app/ai/approve`;
}

const APPROVAL_MARKER = "onedesk-approval:";

/**
 * The token of the record Corsair just held for approval, read from its
 * PermissionRequiredError (the message carries our review link). Null for anything else.
 */
export function heldApprovalToken(error: unknown): string | null {
  if (!(error instanceof Error) || error.name !== "PermissionRequiredError") return null;
  const at = error.message.indexOf(APPROVAL_MARKER);
  if (at < 0) return null;
  const link = error.message.slice(at + APPROVAL_MARKER.length).trim();
  const token = link.split("/").pop() ?? "";
  return /^[A-Za-z0-9_-]{16,200}$/.test(token) ? token : null;
}

export type CorsairSecrets = { kek: string; projectApiKey: string; signingSecret: string };

/**
 * Push (T8.1, T8.2): Corsair verifies each Gmail / Calendar notification and finds the
 * person (tenant); then this listener hears about it. Installed by apps/api at start-up.
 * It must be quick and must not throw: Corsair is still answering the notification.
 */
export type AppChangeListener = (
  provider: "gmail" | "google_calendar",
  tenantId: string,
  data: unknown,
) => Promise<void>;
let changeListener: AppChangeListener | null = null;

export function onAppChange(listener: AppChangeListener | null): void {
  changeListener = listener;
}

/** Runs the listener after a verified notification; errors are logged, never thrown. */
export async function notifyAppChange(
  provider: "gmail" | "google_calendar",
  ctx: { tenantId?: string },
  response: unknown,
): Promise<void> {
  if (!changeListener || !ctx.tenantId) return;
  try {
    await changeListener(provider, ctx.tenantId, (response as { data?: unknown })?.data ?? null);
  } catch (error) {
    logger.error("Push notification handling failed", {
      provider,
      error: (error as Error).name,
    });
  }
}

function build(secrets: CorsairSecrets) {
  installAttachmentSink();
  // D80: our own UI actions are allowed (cautious); the assistant is tightened with runAsAgent.
  // D83: Discard (drafts.delete) for people; still denied under runAsAgent.
  const gmailPermissions = {
    permissions: { mode: "cautious" as const, overrides: { "drafts.delete": "allow" as const } },
  };
  const cautious = { permissions: { mode: "cautious" as const } };
  // D89: Delete event (events.delete, destructive) for people; still denied to the assistant.
  const calendarPermissions = {
    permissions: { mode: "cautious" as const, overrides: { "events.delete": "allow" as const } },
  };
  return createCorsair({
    multiTenancy: true,
    database: getCorsairPool(),
    kek: secrets.kek,
    encryptDataAtRest: true,
    // Phase 6 apps: cautious for people (reads and writes; nothing destructive is used),
    // strict for the assistant, whose writes are held for approval (D94).
    plugins: [
      gmail({
        ...gmailPermissions,
        webhookHooks: {
          messageChanged: { after: (ctx, response) => notifyAppChange("gmail", ctx, response) },
        },
      }),
      googlecalendar({
        ...calendarPermissions,
        webhookHooks: {
          onEventChanged: {
            after: (ctx, response) => notifyAppChange("google_calendar", ctx, response),
          },
        },
      }),
      googledrive(cautious),
      googlesheets(cautious),
      googledocs(cautious),
      googlemeet(cautious),
      slack(cautious),
      github(cautious),
      jira(cautious),
    ],
    permissions: { mode: "asynchronous", timeout: "15m", onTimeout: "deny" },
    // Held assistant actions are reviewed in OneDesk's own chat (Phase 5), not on the Hub:
    // the link names the held record, so the assistant can show it as a preview card.
    manual: {
      approvalBaseUrl: approvalBaseUrl(),
      onApprovalRequired: ({ approvalUrl }) => `${APPROVAL_MARKER}${approvalUrl}`,
    },
    hub: {
      projectApiKey: secrets.projectApiKey,
      signingSecret: secrets.signingSecret,
      ...(env.CORSAIR_HUB_API_URL ? { apiUrl: env.CORSAIR_HUB_API_URL } : {}),
      redirectURL: connectReturnUrl(),
      tunnel: false,
      allowWorkflowExecution: false,
    },
  });
}

type CorsairInstance = ReturnType<typeof build>;

/** Builds a real gateway. Production code uses getCorsair(); tests may call this. */
export function createCorsairGateway(s: CorsairSecrets): CorsairGateway {
  return gatewayFor(build(s));
}

/** Tests: a real gateway and its approvals, sharing one Corsair instance. */
export function createCorsairClients(s: CorsairSecrets): {
  gateway: CorsairGateway;
  approvals: ApprovalGateway;
  apps: AppsGateway;
} {
  const corsair = build(s);
  return { gateway: gatewayFor(corsair), approvals: approvalsFor(corsair), apps: appsFor(corsair) };
}

function gatewayFor(corsair: CorsairInstance): CorsairGateway {
  // Background-safe client: a call to an unconnected app fails with AuthMissingError
  // instead of minting a connect link (and spending the Hub's hourly allowance).
  const tenant = (tenantId: string) => corsair.withTenant(tenantId, { connectLinks: false });
  const mail = (tenantId: string) => tenant(tenantId).gmail.api;
  const gmailGateway: GmailGateway = {
    async listMessageIds(tenantId, options) {
      const res = await mail(tenantId).messages.list({ userId: "me", ...options });
      return {
        ids: (res.messages ?? []).flatMap((m) =>
          m.id ? [{ id: m.id, threadId: m.threadId ?? m.id }] : [],
        ),
        nextPageToken: res.nextPageToken ?? null,
      };
    },
    async getMessage(tenantId, id, format, headers = GMAIL_METADATA_HEADERS) {
      return mail(tenantId).messages.get({
        userId: "me",
        id,
        format,
        ...(format === "metadata" ? { metadataHeaders: headers } : {}),
      });
    },
    async getThread(tenantId, threadId) {
      const thread = await mail(tenantId).threads.get({
        userId: "me",
        id: threadId,
        format: "full",
      });
      return thread.messages ?? [];
    },
    async modifyMessages(tenantId, ids, add, remove) {
      if (ids.length === 0) return;
      await mail(tenantId).messages.batchModify({
        userId: "me",
        ids,
        ...(add.length ? { addLabelIds: add } : {}),
        ...(remove.length ? { removeLabelIds: remove } : {}),
      });
    },
    async trashMessage(tenantId, id) {
      await mail(tenantId).messages.trash({ userId: "me", id });
    },
    async untrashMessage(tenantId, id) {
      await mail(tenantId).messages.untrash({ userId: "me", id });
    },
    async trashThread(tenantId, threadId) {
      await mail(tenantId).threads.trash({ userId: "me", id: threadId });
    },
    async untrashThread(tenantId, threadId) {
      await mail(tenantId).threads.untrash({ userId: "me", id: threadId });
    },
    async listLabels(tenantId) {
      return (await mail(tenantId).labels.list({ userId: "me" })).labels ?? [];
    },
    async createLabel(tenantId, name) {
      return mail(tenantId).labels.create({
        userId: "me",
        label: { name, labelListVisibility: "labelShow", messageListVisibility: "show" },
      });
    },
    async listDrafts(tenantId, { maxResults, pageToken }) {
      const res = await mail(tenantId).drafts.list({
        userId: "me",
        maxResults,
        ...(pageToken ? { pageToken } : {}),
      });
      return {
        drafts: (res.drafts ?? []).flatMap((d) =>
          d.id && d.message?.id ? [{ draftId: d.id, messageId: d.message.id }] : [],
        ),
        nextPageToken: res.nextPageToken ?? null,
      };
    },
    async getDraft(tenantId, draftId, format) {
      const draft = await mail(tenantId).drafts.get({ userId: "me", id: draftId, format });
      return { draftId: draft.id ?? draftId, message: draft.message ?? {} };
    },
    async createDraft(tenantId, raw, threadId) {
      const draft = await mail(tenantId).drafts.create({
        userId: "me",
        draft: { message: { raw, ...(threadId ? { threadId } : {}) } },
      });
      return draftRef(draft);
    },
    async updateDraft(tenantId, draftId, raw, threadId) {
      const draft = await mail(tenantId).drafts.update({
        userId: "me",
        id: draftId,
        draft: { message: { raw, ...(threadId ? { threadId } : {}) } },
      });
      return draftRef(draft, draftId);
    },
    async deleteDraft(tenantId, draftId) {
      await mail(tenantId).drafts.delete({ userId: "me", id: draftId });
    },
    async sendDraft(tenantId, draftId) {
      const sent = await mail(tenantId).drafts.send({ userId: "me", id: draftId });
      if (!sent.id) throw new Error("Gmail sent the draft but returned no message id");
      return { id: sent.id, threadId: sent.threadId ?? sent.id };
    },
    async getAttachment(tenantId, messageId, partId) {
      const file = await mail(tenantId).messages.getAttachment({
        userId: "me",
        messageId,
        partId,
      });
      return { ...fileBytes(file), mimeType: file.contentType, filename: file.filename ?? "" };
    },
  };

  const calendarGateway: CalendarGateway = {
    async listEvents(tenantId, { timeMin, timeMax, pageToken, maxResults = 250 }) {
      const res = await tenant(tenantId).googlecalendar.api.events.getMany({
        calendarId: "primary",
        timeMin,
        timeMax,
        singleEvents: true,
        orderBy: "startTime",
        maxResults,
        ...(pageToken ? { pageToken } : {}),
      });
      return {
        items: (res.items ?? []) as CalendarApiEvent[],
        nextPageToken: res.nextPageToken ?? null,
      };
    },
    async getEvent(tenantId, eventId) {
      const res = await tenant(tenantId).googlecalendar.api.events.get({
        calendarId: "primary",
        id: eventId,
      });
      return res as CalendarApiEvent;
    },
    async createEvent(tenantId, event) {
      // Corsair's schema has no conferenceData; it passes the body through as given.
      const res = await tenant(tenantId).googlecalendar.api.events.create({
        calendarId: "primary",
        event: event as never,
      });
      return res as CalendarApiEvent;
    },
    async updateEvent(tenantId, eventId, event, { sendUpdates, conferenceDataVersion }) {
      const res = await tenant(tenantId).googlecalendar.api.events.update({
        calendarId: "primary",
        id: eventId,
        event: event as never,
        sendUpdates,
        ...(conferenceDataVersion ? { conferenceDataVersion } : {}),
      });
      return res as CalendarApiEvent;
    },
    async deleteEvent(tenantId, eventId, { sendUpdates }) {
      await tenant(tenantId).googlecalendar.api.events.delete({
        calendarId: "primary",
        id: eventId,
        sendUpdates,
      });
    },
  };

  return {
    gmail: gmailGateway,
    calendar: calendarGateway,
    async connectionStatus(tenantId) {
      const status = await corsair.manage.connectionStatus.get({ tenantId });
      const out: Partial<Record<CorsairPluginId, CorsairConnectionState>> = {};
      for (const id of CORSAIR_PLUGIN_IDS) {
        const state = status[id];
        if (state) out[id] = state;
      }
      return out;
    },
    async createConnectLink(tenantId, plugin) {
      const link = await corsair.manage.connect.createLink({
        plugin,
        tenantId,
        oauthMode: env.CORSAIR_OAUTH_MODE,
      });
      return { connectUrl: link.connectUrl, expiresAt: link.expiresAt ?? null };
    },
    async disconnect(tenantId, plugin) {
      const result = await corsair.manage.disconnect({ plugin, tenantId });
      return { disconnected: result.disconnected };
    },
    async accountEmail(tenantId, plugin) {
      if (plugin !== "gmail") return null;
      return (await tenant(tenantId).gmail.keys.get_email_address()) ?? null;
    },
    deliveryHandler() {
      return toExpressHandler(corsair, { basePath: CORSAIR_DELIVERY_PATH });
    },
  };
}

function draftRef(
  draft: { id?: string; message?: { id?: string; threadId?: string } },
  fallbackId?: string,
): GmailDraftRef {
  const draftId = draft.id ?? fallbackId;
  if (!draftId || !draft.message?.id) throw new Error("Gmail returned a draft without ids");
  return { draftId, messageId: draft.message.id, threadId: draft.message.threadId ?? null };
}

// ── attachments over Corsair's inline limit ──────────────────────────────────

/** How long sunk bytes wait to be picked up (they're read right after the call). */
const SINK_TTL_MS = 60_000;
const SINK_PREFIX = "onedesk-sink:";
const sunk = new Map<string, { data: Buffer; expires: number }>();
let sinkInstalled = false;

/**
 * Corsair returns at most 700 KB of a downloaded file inline; bigger files go to the
 * host's sink, which gets the bytes and returns an id (corsair/http setFileSink).
 * Ours keeps them in memory until `fileBytes` picks them up. Idempotent.
 */
export function installAttachmentSink(): void {
  if (sinkInstalled) return;
  sinkInstalled = true;
  setFileSink(
    () => (file) => {
      const now = Date.now();
      for (const [key, entry] of sunk) if (entry.expires < now) sunk.delete(key);
      const id = `${SINK_PREFIX}${randomUUID()}`;
      sunk.set(id, { data: Buffer.from(file.bytes), expires: now + SINK_TTL_MS });
      return id;
    },
    { inlineMaxBytes: FILE_OUTPUT_MAX_BYTES },
  );
}

/** The bytes of a Corsair file output, wherever Corsair put them. */
export function fileBytes(file: FileOutput): { data: Buffer } {
  if (file.contentBase64 !== undefined) return { data: Buffer.from(file.contentBase64, "base64") };
  if (file.text !== undefined) return { data: Buffer.from(file.text, "utf8") };
  if (file.fileId?.startsWith(SINK_PREFIX)) {
    const entry = sunk.get(file.fileId);
    sunk.delete(file.fileId);
    if (entry) return { data: entry.data };
  }
  throw new Error("Gmail attachment content wasn't available");
}

let gateway: CorsairGateway | null | undefined;
let instance: CorsairInstance | undefined;

/** A write Corsair held for approval (one `corsair_permissions` row). */
export type HeldAction = {
  plugin: string;
  endpoint: string;
  status: "pending" | "approved" | "executing" | "completed" | "denied" | "expired" | "failed";
  expiresAt: Date;
};

/**
 * The approval side of Corsair (D94). Every call is scoped to one person (tenant):
 * a token held for someone else is "not found".
 */
export interface ApprovalGateway {
  find(tenantId: string, token: string): Promise<HeldAction | null>;
  /** Pending and not expired → approved / denied. False when it was no longer pending. */
  decide(tenantId: string, token: string, decision: "approved" | "denied"): Promise<boolean>;
  /** Runs an approved record with exactly the arguments Corsair stored. */
  execute(tenantId: string, token: string): Promise<unknown>;
}

function approvalsFor(corsair: CorsairInstance): ApprovalGateway {
  const record = async (tenantId: string, token: string) => {
    const [row] = await systemDb
      .select()
      .from(corsairPermissionsTable)
      .where(
        and(
          eq(corsairPermissionsTable.token, token),
          eq(corsairPermissionsTable.tenantId, tenantId),
        ),
      );
    return row;
  };
  return {
    async find(tenantId, token) {
      const row = await record(tenantId, token);
      if (!row) return null;
      return {
        plugin: row.plugin,
        endpoint: row.endpoint,
        status: row.status as HeldAction["status"],
        expiresAt: new Date(row.expiresAt),
      };
    },
    async decide(tenantId, token, decision) {
      const row = await record(tenantId, token);
      if (!row || row.status !== "pending") return false;
      if (Date.parse(row.expiresAt) <= Date.now()) {
        await systemDb
          .update(corsairPermissionsTable)
          .set({ status: "expired", updatedAt: new Date() })
          .where(eq(corsairPermissionsTable.id, row.id));
        return false;
      }
      const changed = await systemDb
        .update(corsairPermissionsTable)
        .set({ status: decision, updatedAt: new Date() })
        .where(
          and(
            eq(corsairPermissionsTable.id, row.id),
            eq(corsairPermissionsTable.status, "pending"),
          ),
        )
        .returning({ id: corsairPermissionsTable.id });
      return changed.length === 1;
    },
    async execute(tenantId, token) {
      const row = await record(tenantId, token);
      if (!row || row.status !== "approved") throw new Error("held action isn't approved");
      const out = await executePermission(corsair, token);
      if (out.error) throw new Error(`held action failed: ${out.error}`);
      return out.result;
    },
  };
}

/**
 * The Phase 6 apps (Drive, Sheets, Docs, Meet, Slack, GitHub, Jira) through one call:
 * `call(person, plugin, "group.method", args)` runs that plugin's endpoint for that person
 * only (`withTenant`). Each app's service (packages/services/<app>) types its own calls
 * and reads only the fields it needs from the answer. Only allowlisted endpoints may be
 * called (APP_ENDPOINTS), so no caller can reach anything else.
 */
export interface AppsGateway {
  call(tenantId: string, plugin: AppPluginId, endpoint: string, args: object): Promise<unknown>;
}

/** Every endpoint OneDesk uses, per app. Anything else is refused before Corsair. */
export const APP_ENDPOINTS: Record<AppPluginId, readonly string[]> = {
  googledrive: ["files.list", "files.get"],
  googlesheets: [
    "spreadsheets.list",
    "sheets.listSheetsInSpreadsheet",
    "values.get",
    "values.append",
  ],
  googledocs: [
    "documents.searchDocuments",
    "documents.getDocumentPlaintext",
    "documents.createDocumentMarkdown",
  ],
  googlemeet: ["spaces.create", "conferenceRecords.list"],
  slack: ["channels.list", "channels.getHistory", "messages.post", "users.get", "auth.test"],
  github: ["search.issues", "issues.create", "users.getAuthenticated"],
  jira: [
    "issues.search",
    "issues.create",
    "issues.getTransitions",
    "issues.transition",
    "projects.list",
    "users.getCurrent",
  ],
};

export function assertAppEndpoint(plugin: AppPluginId, endpoint: string): void {
  if (!APP_ENDPOINTS[plugin]?.includes(endpoint)) {
    throw new Error(`endpoint not allowed: ${plugin}.${endpoint}`);
  }
}

function appsFor(corsair: CorsairInstance): AppsGateway {
  return {
    async call(tenantId, plugin, endpoint, args) {
      assertAppEndpoint(plugin, endpoint);
      const [group, method] = endpoint.split(".") as [string, string];
      const api = (
        corsair.withTenant(tenantId, { connectLinks: false }) as unknown as Record<
          string,
          { api: Record<string, Record<string, (a: object) => Promise<unknown>>> }
        >
      )[plugin]?.api;
      const fn = api?.[group]?.[method];
      if (typeof fn !== "function") throw new Error(`endpoint missing: ${plugin}.${endpoint}`);
      return fn(args);
    },
  };
}

let apps: AppsGateway | null | undefined;

/** The apps gateway, or null when Corsair isn't configured on this server. */
export function getApps(): AppsGateway | null {
  if (apps === undefined) {
    const s = secrets();
    apps = s ? appsFor(instanceFor(s)) : null;
  }
  return apps;
}

/** Tests only: swap in a fake (or null); undefined resets. */
export function setAppsForTests(fake: AppsGateway | null | undefined): void {
  apps = fake;
}

let approvals: ApprovalGateway | null | undefined;

/** Corsair's approvals, or null when Corsair isn't configured on this server. */
export function getApprovals(): ApprovalGateway | null {
  if (approvals === undefined) {
    const s = secrets();
    approvals = s ? approvalsFor(instanceFor(s)) : null;
  }
  return approvals;
}

/** Tests only: swap in fake approvals (or null); undefined resets. */
export function setApprovalsForTests(fake: ApprovalGateway | null | undefined): void {
  approvals = fake;
}

function instanceFor(s: CorsairSecrets): CorsairInstance {
  instance ??= build(s);
  return instance;
}

function secrets(): CorsairSecrets | null {
  const {
    CORSAIR_KEK: kek,
    CORSAIR_API_KEY: projectApiKey,
    CORSAIR_SIGNING_SECRET: signingSecret,
  } = env;
  return kek && projectApiKey && signingSecret ? { kek, projectApiKey, signingSecret } : null;
}

/** True when CORSAIR_KEK, CORSAIR_API_KEY and CORSAIR_SIGNING_SECRET are all set. */
export function corsairConfigured(): boolean {
  return secrets() !== null;
}

/** The Corsair gateway, or null when Corsair isn't configured on this server. */
export function getCorsair(): CorsairGateway | null {
  if (gateway === undefined) {
    const s = secrets();
    gateway = s ? gatewayFor(instanceFor(s)) : null;
  }
  return gateway;
}

/** Tests only: swap in a fake gateway (or null for "not configured"); undefined resets. */
export function setCorsairForTests(fake: CorsairGateway | null | undefined): void {
  gateway = fake;
}

/**
 * Corsair's "this person has to connect (again)" errors. `AuthMissingError` with
 * reason 'revoked' and `ReconnectRequiredError` both mean the stored grant stopped
 * working; a plain AuthMissingError means it never existed.
 */
export function corsairAuthProblem(error: unknown): "reconnect" | "missing" | null {
  if (error instanceof ReconnectRequiredError) return "reconnect";
  if (error instanceof AuthMissingError)
    return error.reason === "revoked" ? "reconnect" : "missing";
  return null;
}
