/**
 * IntegrationsService (T2.3, T2.5, T2.7; ARCHITECTURE §5): our view of each app
 * connection, kept in step with Corsair.
 *
 * Corsair says `connected` or not; it can't tell "never connected" from "access
 * stopped working" (both are `missing_credentials`). Our connected_accounts row
 * remembers which, so a lost grant becomes `needs_reconnect` (banner + Reconnect)
 * while a new person just sees "Connect".
 */
import { and, eq, inArray, type Tx } from "@repo/database";
import { calendarEventsTable, connectedAccountsTable, emailsTable } from "@repo/database/schema";
import { logger } from "@repo/logger";
import {
  corsairAuthProblem,
  getCorsair,
  type CorsairConnectionState,
  type CorsairGateway,
  type CorsairPluginId,
} from "../clients/corsair";
import { publish } from "../realtime";
import type HistoryService from "../history";
import { withUserTx } from "../utils/db-context";
import { enqueueJob } from "../utils/jobs";
import {
  IntegrationNotConnectedError,
  NotConfiguredError,
  ReconnectRequiredError,
  UpstreamError,
} from "../utils/errors";
import { defaultReturnTo, resolveReturnTo } from "../utils/return-to";
import {
  PROVIDER_NAMES,
  connectableProviders,
  providers,
  type ConnectableProvider,
  type FinishConnect,
  type IntegrationStatus,
  type IntegrationsOverview,
  type Provider,
} from "./model";

/** A connect link not finished within this long is treated as abandoned. */
export const PENDING_CONNECT_TTL_MS = 60 * 60_000;

export const PLUGIN: Record<ConnectableProvider, CorsairPluginId> = {
  gmail: "gmail",
  google_calendar: "googlecalendar",
  google_drive: "googledrive",
  google_sheets: "googlesheets",
  google_docs: "googledocs",
  google_meet: "googlemeet",
  slack: "slack",
  github: "github",
  jira: "jira",
};

const RECONNECT_MESSAGE = (name: string) =>
  `OneDesk can't reach ${name} any more. Reconnect to keep it working.`;

type Row = typeof connectedAccountsTable.$inferSelect;

/**
 * Next status from ours + Corsair's (pure, so it's easy to test).
 * - Corsair connected → connected.
 * - Otherwise a connection that worked before → needs_reconnect;
 *   a connect still within the TTL → connecting; an abandoned one → back to
 *   not_connected (or needs_reconnect if it had worked before);
 *   anything else stays as it is.
 */
export function nextStatus(
  current: IntegrationStatus | undefined,
  corsair: CorsairConnectionState | undefined,
  pending: { startedAt: Date | null; everConnected: boolean },
  now: Date,
): IntegrationStatus {
  if (corsair === "connected") return "connected";
  const status = current ?? "not_connected";
  if (status === "connected") return "needs_reconnect";
  if (status === "connecting") {
    const fresh =
      pending.startedAt !== null &&
      now.getTime() - pending.startedAt.getTime() < PENDING_CONNECT_TTL_MS;
    if (fresh) return "connecting";
    return pending.everConnected ? "needs_reconnect" : "not_connected";
  }
  return status;
}

export default class IntegrationsService {
  constructor(
    private readonly history: HistoryService,
    private readonly corsair: () => CorsairGateway | null = getCorsair,
  ) {}

  /** Every app with its status, after checking Corsair (GET /integrations). */
  async overview(userId: string, now: Date = new Date()): Promise<IntegrationsOverview> {
    const gateway = this.corsair();
    const rows = await this.reconcile(userId, gateway, now);
    return {
      configured: gateway !== null,
      apps: providers.map((provider) => {
        const row = rows.get(provider);
        return {
          provider,
          name: PROVIDER_NAMES[provider],
          available: (connectableProviders as readonly Provider[]).includes(provider),
          status: row?.status ?? "not_connected",
          accountEmail: row?.status === "connected" ? (row.accountEmail ?? null) : null,
          connectedAt:
            row?.status === "connected" ? (row.connectedAt?.toISOString() ?? null) : null,
          errorMessage:
            row && (row.status === "needs_reconnect" || row.status === "error")
              ? (row.errorMessage ?? null)
              : null,
        };
      }),
    };
  }

  /** Starts connecting: a Hub link to open, with the allowlisted return address saved. */
  async createConnectLink(
    userId: string,
    provider: ConnectableProvider,
    returnTo?: string,
    now: Date = new Date(),
  ): Promise<{ connectUrl: string }> {
    const gateway = this.requireCorsair();
    const target = resolveReturnTo(returnTo);
    let connectUrl: string;
    try {
      ({ connectUrl } = await gateway.createConnectLink(userId, PLUGIN[provider]));
    } catch (error) {
      logger.error("Corsair connect link failed", { provider, error: errorName(error) });
      throw new UpstreamError("Corsair", { cause: error });
    }
    // The browser is sent here: only ever a web page from the Hub, never a script URL.
    const url = safeHttpUrl(connectUrl);
    if (!url) {
      logger.error("Corsair returned an unusable connect URL", { provider });
      throw new UpstreamError("Corsair");
    }

    await withUserTx(userId, async (tx) => {
      const [existing] = await this.rowsFor(tx, userId, [provider]);
      await this.upsert(tx, userId, provider, {
        status: existing?.status === "connected" ? "connected" : "connecting",
        returnTo: target,
        connectStartedAt: now,
      });
    });
    return { connectUrl: url };
  }

  /**
   * The person is back from the Hub (web page /app/integrations/return). Settles the
   * status and hands back the saved return address, once.
   */
  async finishConnect(userId: string, now: Date = new Date()): Promise<FinishConnect> {
    const rows = await this.reconcile(userId, this.corsair(), now);
    const pending = [...rows.values()]
      .filter(
        (r) =>
          r.returnTo !== null &&
          r.connectStartedAt !== null &&
          now.getTime() - r.connectStartedAt.getTime() < PENDING_CONNECT_TTL_MS,
      )
      .sort((a, b) => b.connectStartedAt!.getTime() - a.connectStartedAt!.getTime())[0];
    if (!pending || !isConnectable(pending.provider)) {
      return { returnTo: defaultReturnTo(), provider: null, status: null };
    }
    await withUserTx(userId, (tx) =>
      tx
        .update(connectedAccountsTable)
        .set({ returnTo: null })
        .where(
          and(eq(connectedAccountsTable.userId, userId), eq(connectedAccountsTable.id, pending.id)),
        ),
    );
    // Other open tabs (and the sidebar) update at once (T8.3).
    await publish(userId, "apps");
    return { returnTo: pending.returnTo!, provider: pending.provider, status: pending.status };
  }

  /** Removes OneDesk's access (stored credentials) for one app. */
  async disconnect(userId: string, provider: ConnectableProvider): Promise<void> {
    const gateway = this.requireCorsair();
    try {
      await gateway.disconnect(userId, PLUGIN[provider]);
    } catch (error) {
      logger.error("Corsair disconnect failed", { provider, error: errorName(error) });
      throw new UpstreamError("Corsair", { cause: error });
    }
    await withUserTx(userId, async (tx) => {
      const [existing] = await this.rowsFor(tx, userId, [provider]);
      await this.upsert(tx, userId, provider, {
        status: "disconnected",
        accountEmail: null,
        corsairAccountId: null,
        connectedAt: null,
        returnTo: null,
        connectStartedAt: null,
        errorMessage: null,
      });
      // D82: OneDesk stops showing that app's data, so its copies go too.
      if (provider === "gmail") await tx.delete(emailsTable).where(eq(emailsTable.userId, userId));
      if (provider === "google_calendar") {
        await tx.delete(calendarEventsTable).where(eq(calendarEventsTable.userId, userId));
      }
      if (existing && existing.status !== "disconnected" && existing.status !== "not_connected") {
        await this.history.log(tx, userId, {
          action: "integration_disconnected",
          source: "user",
          summary: `Disconnected ${PROVIDER_NAMES[provider]}`,
          entityType: "integration",
          entityId: provider,
          metadata: { provider },
        });
      }
    });
    await publish(userId, "apps");
  }

  /**
   * T2.5: for Gmail / Calendar services. Turns a Corsair auth error into our error
   * (and marks the app needs_reconnect when the grant stopped working); returns
   * other errors unchanged.
   */
  async translateCorsairError(
    userId: string,
    provider: ConnectableProvider,
    error: unknown,
  ): Promise<unknown> {
    const problem = corsairAuthProblem(error);
    const name = PROVIDER_NAMES[provider];
    if (problem === "missing") return new IntegrationNotConnectedError(name);
    if (problem === "reconnect") {
      await withUserTx(userId, (tx) =>
        tx
          .update(connectedAccountsTable)
          .set({ status: "needs_reconnect", errorMessage: RECONNECT_MESSAGE(name) })
          .where(
            and(
              eq(connectedAccountsTable.userId, userId),
              eq(connectedAccountsTable.provider, provider),
              eq(connectedAccountsTable.status, "connected"),
            ),
          ),
      );
      return new ReconnectRequiredError(name, { cause: error });
    }
    return error;
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private requireCorsair(): CorsairGateway {
    const gateway = this.corsair();
    if (!gateway) {
      throw new NotConfiguredError("Corsair", "Connecting apps isn't set up on this server yet.");
    }
    return gateway;
  }

  private rowsFor(tx: Tx, userId: string, only?: readonly Provider[]): Promise<Row[]> {
    return tx
      .select()
      .from(connectedAccountsTable)
      .where(
        only
          ? and(
              eq(connectedAccountsTable.userId, userId),
              inArray(connectedAccountsTable.provider, [...only]),
            )
          : eq(connectedAccountsTable.userId, userId),
      );
  }

  private async upsert(
    tx: Tx,
    userId: string,
    provider: Provider,
    values: Partial<Omit<Row, "id" | "userId" | "provider" | "createdAt" | "updatedAt">>,
  ): Promise<void> {
    await tx
      .insert(connectedAccountsTable)
      .values({ userId, provider, ...values })
      .onConflictDoUpdate({
        target: [connectedAccountsTable.userId, connectedAccountsTable.provider],
        set: values,
      });
  }

  /** Reads our rows, asks Corsair, writes any status changes. Corsair being down never breaks the page. */
  private async reconcile(
    userId: string,
    gateway: CorsairGateway | null,
    now: Date,
  ): Promise<Map<Provider, Row>> {
    const before = await withUserTx(userId, (tx) => this.rowsFor(tx, userId));
    const rows = new Map(before.map((r) => [r.provider, r]));
    if (!gateway) return rows;

    let corsair: Partial<Record<CorsairPluginId, CorsairConnectionState>>;
    try {
      corsair = await gateway.connectionStatus(userId);
    } catch (error) {
      logger.warn("Corsair connection status unavailable", { error: errorName(error) });
      return rows;
    }

    const changes: {
      provider: ConnectableProvider;
      status: IntegrationStatus;
      email: string | null;
    }[] = [];
    for (const provider of connectableProviders) {
      const row = rows.get(provider);
      const status = nextStatus(
        row?.status,
        corsair[PLUGIN[provider]],
        { startedAt: row?.connectStartedAt ?? null, everConnected: row?.connectedAt != null },
        now,
      );
      if (status === (row?.status ?? "not_connected")) continue;
      const email =
        status === "connected"
          ? await gateway.accountEmail(userId, PLUGIN[provider]).catch(() => null)
          : null;
      changes.push({ provider, status, email });
    }
    if (changes.length === 0) return rows;

    await withUserTx(userId, async (tx) => {
      for (const { provider, status, email } of changes) {
        const name = PROVIDER_NAMES[provider];
        if (status === "connected") {
          await this.upsert(tx, userId, provider, {
            status,
            accountEmail: email,
            connectedAt: now,
            errorMessage: null,
          });
          await this.history.log(tx, userId, {
            action: "integration_connected",
            source: "user",
            summary: `Connected ${name}`,
            entityType: "integration",
            entityId: provider,
            metadata: { provider },
          });
        } else if (status === "needs_reconnect") {
          await this.upsert(tx, userId, provider, {
            status,
            errorMessage: RECONNECT_MESSAGE(name),
          });
        } else {
          await this.upsert(tx, userId, provider, {
            status,
            returnTo: null,
            connectStartedAt: null,
          });
        }
      }
    });
    // T2.6: the first import runs in the background once Gmail / Calendar works.
    if (changes.some((c) => c.provider === "gmail" && c.status === "connected")) {
      await enqueueJob("gmail-import", { userId }, { singletonKey: `gmail-import:${userId}` });
    }
    if (changes.some((c) => c.provider === "google_calendar" && c.status === "connected")) {
      await enqueueJob(
        "calendar-import",
        { userId },
        { singletonKey: `calendar-import:${userId}` },
      );
    }
    const after = await withUserTx(userId, (tx) => this.rowsFor(tx, userId));
    return new Map(after.map((r) => [r.provider, r]));
  }
}

function isConnectable(provider: Provider): provider is ConnectableProvider {
  return (connectableProviders as readonly Provider[]).includes(provider);
}

/** https (or http on localhost, for development) only; anything else is refused. */
function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol === "https:") return url.toString();
    if (
      url.protocol === "http:" &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1")
    ) {
      return url.toString();
    }
  } catch {
    // fall through
  }
  return null;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}
