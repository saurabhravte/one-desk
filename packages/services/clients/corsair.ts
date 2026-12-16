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
 *   keeps the stricter of the two modes (D80).
 */
import { getCorsairPool } from "@repo/database";
import {
  AuthMissingError,
  ReconnectRequiredError,
  createCorsair,
  runWithMode,
  toExpressHandler,
  type ExpressHandler,
} from "corsair";
import { gmail } from "@corsair-dev/gmail";
import { googlecalendar } from "@corsair-dev/googlecalendar";
import { env } from "../env";

/** Corsair plugin ids we register. */
export type CorsairPluginId = "gmail" | "googlecalendar";
export const CORSAIR_PLUGIN_IDS = [
  "gmail",
  "googlecalendar",
] as const satisfies readonly CorsairPluginId[];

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
  /** `metadata`: headers + labels + snippet (imports); `full`: with the body (thread view). */
  getMessage(tenantId: string, id: string, format: "metadata" | "full"): Promise<GmailApiMessage>;
  getThread(tenantId: string, threadId: string): Promise<GmailApiMessage[]>;
  /** Adds/removes labels on up to 1,000 messages in one call. */
  modifyMessages(tenantId: string, ids: string[], add: string[], remove: string[]): Promise<void>;
  trashMessage(tenantId: string, id: string): Promise<void>;
  untrashMessage(tenantId: string, id: string): Promise<void>;
  trashThread(tenantId: string, threadId: string): Promise<void>;
  untrashThread(tenantId: string, threadId: string): Promise<void>;
  listLabels(tenantId: string): Promise<GmailApiLabel[]>;
}

/** Headers the import asks Gmail for (format "metadata"). */
export const GMAIL_METADATA_HEADERS = ["From", "To", "Cc", "Subject", "Date"];

/**
 * Runs Corsair calls made on behalf of the AI assistant (Phase 5): every plugin is
 * tightened to `strict` for the duration, whatever the plugin's own mode.
 */
export function runAsAgent<T>(fn: () => T): T {
  return runWithMode("strict", fn);
}

/** Everything the rest of the code may ask of Corsair. */
export interface CorsairGateway {
  gmail: GmailGateway;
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

export type CorsairSecrets = { kek: string; projectApiKey: string; signingSecret: string };

function build(secrets: CorsairSecrets) {
  // D80: our own UI actions are allowed; the assistant is tightened with runAsAgent.
  const cautious = { permissions: { mode: "cautious" as const } };
  return createCorsair({
    multiTenancy: true,
    database: getCorsairPool(),
    kek: secrets.kek,
    encryptDataAtRest: true,
    plugins: [gmail(cautious), googlecalendar(cautious)],
    permissions: { mode: "asynchronous", timeout: "15m", onTimeout: "deny" },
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
    async getMessage(tenantId, id, format) {
      return mail(tenantId).messages.get({
        userId: "me",
        id,
        format,
        ...(format === "metadata" ? { metadataHeaders: GMAIL_METADATA_HEADERS } : {}),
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
  };

  return {
    gmail: gmailGateway,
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

let gateway: CorsairGateway | null | undefined;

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
    gateway = s ? createCorsairGateway(s) : null;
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