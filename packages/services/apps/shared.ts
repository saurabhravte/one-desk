/**
 * What every Phase 6 app module shares (T6.1–T6.7): one way to call an app for a person,
 * with the same checks and error words as Gmail and Calendar.
 *
 * - The person's id always comes from the session (never from input), and Corsair only
 *   ever runs the call for that person (`withTenant`).
 * - The app must be connected; otherwise "Connect Slack first."
 * - Corsair's auth problems become "Reconnect …" (and mark the connection), anything else
 *   "We couldn't reach …". Nothing about the call's content is logged.
 * - `hold` makes a write as the assistant: Corsair holds it for approval (D94).
 */
import { and, eq } from "@repo/database";
import { connectedAccountsTable } from "@repo/database/schema";
import { logger } from "@repo/logger";
import {
  getApps,
  heldApprovalToken,
  runAsAgent,
  type AppPluginId,
  type AppsGateway,
} from "../clients/corsair";
import type HistoryService from "../history";
import type IntegrationsService from "../integrations";
import { PROVIDER_NAMES, type Provider } from "../integrations/model";
import { withUserTx } from "../utils/db-context";
import {
  AppError,
  IntegrationNotConnectedError,
  NotConfiguredError,
  UpstreamError,
} from "../utils/errors";

export type AppProvider = Exclude<Provider, "gmail" | "google_calendar">;

export const APP_PLUGIN: Record<AppProvider, AppPluginId> = {
  google_drive: "googledrive",
  google_sheets: "googlesheets",
  google_docs: "googledocs",
  google_meet: "googlemeet",
  slack: "slack",
  github: "github",
  jira: "jira",
};

export class AppClient {
  constructor(
    private readonly integrations: IntegrationsService,
    private readonly history: HistoryService,
    private readonly gateway: () => AppsGateway | null = getApps,
  ) { }

  private apps(): AppsGateway {
    const g = this.gateway();
    if (!g) {
      throw new NotConfiguredError("Corsair", "Connecting apps isn't set up on this server yet.");
    }
    return g;
  }

  /** The app is connected for this person (connected, or working but flagged). */
  async requireConnected(userId: string, provider: AppProvider): Promise<void> {
    const [row] = await withUserTx(userId, (tx) =>
      tx
        .select({ status: connectedAccountsTable.status })
        .from(connectedAccountsTable)
        .where(
          and(
            eq(connectedAccountsTable.userId, userId),
            eq(connectedAccountsTable.provider, provider),
          ),
        ),
    );
    if (row?.status !== "connected") {
      throw new IntegrationNotConnectedError(PROVIDER_NAMES[provider]);
    }
  }

  /** Runs one allowlisted endpoint for the person. */
  async call<T = unknown>(
    userId: string,
    provider: AppProvider,
    endpoint: string,
    args: object,
  ): Promise<T> {
    await this.requireConnected(userId, provider);
    const gateway = this.apps();
    try {
      return (await gateway.call(userId, APP_PLUGIN[provider], endpoint, args)) as T;
    } catch (error) {
      if (error instanceof AppError) throw error;
      const mapped = await this.integrations.translateCorsairError(userId, provider, error);
      if (mapped !== error) throw mapped;
      logger.error("App call failed", { app: provider, endpoint, error: errorName(error) });
      throw new UpstreamError(PROVIDER_NAMES[provider], { cause: error });
    }
  }

  /**
   * Makes a write as the assistant. Corsair's strict mode holds it and we return the
   * approval token; a write that ran or failed otherwise is an error (never a silent write).
   */
  async hold(
    userId: string,
    provider: AppProvider,
    endpoint: string,
    args: object,
  ): Promise<string> {
    await this.requireConnected(userId, provider);
    const gateway = this.apps();
    try {
      await runAsAgent(() => gateway.call(userId, APP_PLUGIN[provider], endpoint, args));
    } catch (error) {
      const token = heldApprovalToken(error);
      if (token) return token;
      if (error instanceof AppError) throw error;
      const mapped = await this.integrations.translateCorsairError(userId, provider, error);
      if (mapped !== error) throw mapped;
      throw new UpstreamError(PROVIDER_NAMES[provider], { cause: error });
    }
    logger.error("Corsair ran an assistant write without holding it", { app: provider });
    throw new HeldWriteError();
  }

  /** Records a write in History (people's own, or the assistant's after approval). */
  async record(
    userId: string,
    entry: {
      provider: AppProvider;
      operation: string;
      summary: string;
      source: "user" | "ai";
      entityId?: string;
      agentSessionId?: string;
    },
  ): Promise<void> {
    await withUserTx(userId, (tx) =>
      this.history.log(tx, userId, {
        action: "app_action",
        source: entry.source,
        summary: entry.summary.slice(0, 300),
        entityType: entry.provider,
        ...(entry.entityId ? { entityId: entry.entityId.slice(0, 200) } : {}),
        metadata: { app: entry.provider, operation: entry.operation },
        ...(entry.agentSessionId ? { agentSessionId: entry.agentSessionId } : {}),
      }),
    );
  }
}

export class HeldWriteError extends AppError {
  readonly code = "BAD_GATEWAY";
  constructor() {
    super("assistant write not held", "That couldn't be prepared safely. Nothing was changed.");
  }
}

/** Reads a string field from an unknown object (apps answer loosely typed JSON). */
export function str(value: unknown, key: string): string | null {
  if (!value || typeof value !== "object") return null;
  const v = (value as Record<string, unknown>)[key];
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : null;
}

export function arr(value: unknown, key: string): unknown[] {
  if (!value || typeof value !== "object") return [];
  const v = (value as Record<string, unknown>)[key];
  return Array.isArray(v) ? v : [];
}

export function obj(value: unknown, key: string): unknown {
  if (!value || typeof value !== "object") return null;
  return (value as Record<string, unknown>)[key] ?? null;
}

/** Escapes a value for a Google Drive query string ('…'). */
export function driveQuoted(text: string): string {
  return `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}