/**
 * WebhooksService: verify → idempotency row → dispatch to the owning module
 * (SECURITY §8). Only the HTTP shell lives in apps/api. Runs as app_system.
 * Clerk now; Corsair (T8.2) and Razorpay (T7.5b) join here.
 */
import { and, eq, sql, systemDb } from "@repo/database";
import { webhookEventsTable } from "@repo/database/schema";
import { logger } from "@repo/logger";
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
  ) {}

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
