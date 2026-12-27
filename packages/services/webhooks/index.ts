/**
 * WebhooksService: verify → idempotency row → dispatch to the owning module
 * (SECURITY §8). Only the HTTP shell lives in apps/api. Runs as app_system.
 * Clerk, Razorpay (T7.5b) and Corsair push (T8.2).
 */
import { and, eq, sql, systemDb } from "@repo/database";
import { usersTable, webhookEventsTable } from "@repo/database/schema";
import { logger } from "@repo/logger";
import { createHash } from "node:crypto";
import type BillingService from "../billing";
import type SyncService from "../sync";
import { PUSH_DEBOUNCE_SECONDS } from "../sync";
import type { RazorpayEvent } from "../billing";
import { razorpayConfig, verifyWebhookSignature } from "../clients/razorpay";
import {
  toClerkUserProfile,
  verifyClerkWebhook,
  type ClerkWebhookEvent,
  type SvixHeaders,
} from "../clients/clerk";
import { env } from "../env";
import type HistoryService from "../history";
import type UserService from "../user";
import { withSystemTx } from "../utils/db-context";
import { redactString } from "../utils/redact";
import type { WebhookOutcome, WebhookProvider } from "./model";

export type ClerkHeaders = SvixHeaders;

const HANDLED_CLERK_EVENTS = new Set([
  "user.created",
  "user.updated",
  "user.deleted",
  "session.created",
]);

class WebhooksService {
  constructor(
    private readonly users: UserService,
    private readonly history: HistoryService,
    private readonly billing?: BillingService,
    private readonly sync?: SyncService,
  ) { }

  /**
   * Corsair push (T8.1, T8.2): Corsair already checked the notification and found the
   * tenant. We check the tenant is one of our people, record the event once (a repeat
   * is skipped), and queue a quick sync a moment later so a burst becomes one sync.
   */
  async handleCorsairChange(
    provider: "gmail" | "google_calendar",
    tenantId: string,
    data: unknown,
  ): Promise<WebhookOutcome> {
    if (!this.sync || !/^[0-9a-f-]{36}$/i.test(tenantId)) {
      return { status: "rejected", reason: "unknown-tenant" };
    }
    const [user] = await systemDb
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.id, tenantId));
    if (!user) return { status: "rejected", reason: "unknown-tenant" };
    const type =
      typeof (data as { type?: unknown })?.type === "string"
        ? String((data as { type: string }).type).slice(0, 40)
        : "changed";
    const eventType = `${provider}.${type}`;
    const eventId = `sha256:${createHash("sha256")
      .update(`${provider}|${tenantId}|${JSON.stringify(data ?? null)}`)
      .digest("hex")}`;
    if (!(await this.claim("corsair", eventId, eventType))) {
      return { status: "skipped", reason: "duplicate", eventType };
    }
    const queued = await this.sync.queue(
      user.id,
      provider === "gmail" ? "gmail" : "calendar",
      PUSH_DEBOUNCE_SECONDS,
    );
    await this.finish("corsair", eventId, {
      status: queued ? "processed" : "failed",
      userId: user.id,
      ...(queued ? {} : { error: "could not queue sync" }),
    });
    return queued
      ? { status: "processed", eventType }
      : { status: "rejected", reason: "queue-unavailable" };
  }

  /**
   * Records the event once. A duplicate of a processed/skipped event returns false;
   * a retry of a FAILED event is claimed again so the sender's retry can succeed.
   */
  private async claim(
    provider: WebhookProvider,
    eventId: string,
    eventType: string,
  ): Promise<boolean> {
    const rows = await systemDb
      .insert(webhookEventsTable)
      .values({ provider, eventId, eventType })
      .onConflictDoUpdate({
        target: [webhookEventsTable.provider, webhookEventsTable.eventId],
        set: { status: "received", error: null },
        setWhere: eq(webhookEventsTable.status, "failed"),
      })
      .returning({ id: webhookEventsTable.id });
    return rows.length > 0;
  }

  private async finish(
    provider: WebhookProvider,
    eventId: string,
    update: { status: "processed" | "skipped" | "failed"; error?: string; userId?: string | null },
  ): Promise<void> {
    await systemDb
      .update(webhookEventsTable)
      .set({
        status: update.status,
        error: update.error ?? null,
        userId: update.userId ?? null,
        processedAt: sql`now()`,
      })
      .where(
        and(eq(webhookEventsTable.provider, provider), eq(webhookEventsTable.eventId, eventId)),
      );
  }

  async handleClerk(rawBody: string, headers: ClerkHeaders): Promise<WebhookOutcome> {
    let event: ClerkWebhookEvent & { svixId: string };
    try {
      event = verifyClerkWebhook(rawBody, headers, env.CLERK_WEBHOOK_SIGNING_SECRET);
    } catch (error) {
      logger.warn("Clerk webhook rejected", { reason: (error as Error).message });
      return { status: "rejected", reason: "invalid-signature" };
    }

    if (!(await this.claim("clerk", event.svixId, event.type))) {
      return { status: "skipped", reason: "duplicate", eventType: event.type };
    }
    if (!HANDLED_CLERK_EVENTS.has(event.type)) {
      await this.finish("clerk", event.svixId, { status: "skipped" });
      return { status: "skipped", reason: "ignored-event", eventType: event.type };
    }

    try {
      const userId = await this.dispatchClerk(event);
      await this.finish("clerk", event.svixId, { status: "processed", userId });
      return { status: "processed", eventType: event.type };
    } catch (error) {
      await this.finish("clerk", event.svixId, {
        status: "failed",
        error: redactString(String((error as Error).message ?? error)).slice(0, 500),
      });
      throw error; // 5xx → Svix retries; the failed row is re-claimed then
    }
  }

  /**
   * Razorpay (D22): HMAC of the RAW body with the webhook secret, then one row per
   * `x-razorpay-event-id` (a hash of the body if the header is missing), then billing.
   * Not set up on this server → "not-configured" (the route answers 503 so nothing is lost).
   */
  async handleRazorpay(
    rawBody: Buffer,
    headers: { signature: string | undefined; eventId: string | undefined },
  ): Promise<WebhookOutcome> {
    const config = razorpayConfig();
    if (!config || !this.billing) return { status: "rejected", reason: "not-configured" };
    if (!headers.signature || !verifyWebhookSignature(config, rawBody, headers.signature)) {
      logger.warn("Razorpay webhook rejected", { reason: "invalid-signature" });
      return { status: "rejected", reason: "invalid-signature" };
    }
    let event: RazorpayEvent;
    try {
      event = JSON.parse(rawBody.toString("utf8")) as RazorpayEvent;
      if (typeof event.event !== "string") throw new Error("no event type");
    } catch {
      return { status: "rejected", reason: "invalid-body" };
    }
    const eventId =
      headers.eventId && /^[A-Za-z0-9_.:-]{1,100}$/.test(headers.eventId)
        ? headers.eventId
        : `sha256:${createHash("sha256").update(rawBody).digest("hex")}`;
    if (!(await this.claim("razorpay", eventId, event.event))) {
      return { status: "skipped", reason: "duplicate", eventType: event.event };
    }
    if (!event.event.startsWith("subscription.")) {
      // Payments arrive with subscription.charged (both entities); the rest isn't ours.
      await this.finish("razorpay", eventId, { status: "skipped" });
      return { status: "skipped", reason: "ignored-event", eventType: event.event };
    }
    try {
      const userId = await this.billing.applyWebhook(event);
      await this.finish("razorpay", eventId, {
        status: userId ? "processed" : "skipped",
        userId,
      });
      return userId
        ? { status: "processed", eventType: event.event }
        : { status: "skipped", reason: "ignored-event", eventType: event.event };
    } catch (error) {
      await this.finish("razorpay", eventId, {
        status: "failed",
        error: redactString(String((error as Error).message ?? error)).slice(0, 500),
      });
      throw error; // 5xx → Razorpay retries
    }
  }

  /** Returns the internal user id the event concerned (when it still exists). */
  private async dispatchClerk(event: ClerkWebhookEvent): Promise<string | null> {
    switch (event.type) {
      case "user.created":
      case "user.updated": {
        const profile = toClerkUserProfile(event.data as Parameters<typeof toClerkUserProfile>[0]);
        return (await this.users.upsertFromClerkProfile(profile)).userId;
      }
      case "user.deleted": {
        const clerkId = typeof event.data.id === "string" ? event.data.id : null;
        if (clerkId) await this.users.deleteByClerkId(clerkId);
        return null;
      }
      case "session.created": {
        const clerkId = typeof event.data.user_id === "string" ? event.data.user_id : null;
        const userId = clerkId ? await this.users.findIdByClerkId(clerkId) : null;
        if (!userId) return null; // first sign-in: the user row arrives with user.created
        await withSystemTx((tx) =>
          this.history.log(tx, userId, {
            action: "login",
            source: "user",
            summary: "Signed in",
            entityType: "session",
            entityId: typeof event.data.id === "string" ? event.data.id : undefined,
          }),
        );
        return userId;
      }
      default:
        return null;
    }
  }
}

export default WebhooksService;