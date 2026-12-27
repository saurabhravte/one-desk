/**
 * BillingService (T7.5b, D22, ARCHITECTURE §14b): Razorpay Subscriptions for Pro.
 * Upgrade creates a subscription and opens Checkout; Checkout's answer is checked
 * (HMAC) but only shows "activating"; the plan changes ONLY when a verified webhook
 * says so (`applyWebhook`, run as app_system because people can't change their plan).
 */
import { and, desc, eq, inArray, sql, type Tx } from "@repo/database";
import {
  aiUsageTable,
  paymentsTable,
  planLimitsTable,
  subscriptionsTable,
  userSettingsTable,
  usersTable,
} from "@repo/database/schema";
import {
  getRazorpay,
  razorpayConfig,
  verifyCheckoutSignature,
  type RazorpaySubscription,
} from "../clients/razorpay";
import type HistoryService from "../history";
import { publish } from "../realtime";
import { localDateKey } from "../utils/dates";
import { withSystemTx, withUserTx } from "../utils/db-context";
import { ConflictError, NotConfiguredError, NotFoundError, ValidationError } from "../utils/errors";
import type { BillingOverview } from "./model";

/** Months a subscription may renew for before Razorpay needs a new one (10 years). */
const TOTAL_COUNT = 120;
const ENDED = new Set(["halted", "cancelled", "completed", "expired"]);
const STATUSES = new Set([
  "created",
  "authenticated",
  "active",
  "pending",
  "halted",
  "cancelled",
  "completed",
  "expired",
]);
type SubStatus = (typeof subscriptionsTable.$inferSelect)["status"];

const notConfigured = () =>
  new NotConfiguredError(
    "billing",
    "Upgrading isn't set up on this OneDesk server yet. Whoever runs it can add the payment keys.",
  );

/** The parts of a Razorpay webhook we read (everything else is ignored). */
export type RazorpayEvent = {
  event: string;
  payload?: {
    subscription?: { entity?: Partial<RazorpaySubscription> & { id?: string } };
    payment?: {
      entity?: { id?: string; amount?: number; currency?: string; status?: string };
    };
  };
};

class BillingService {
  constructor(private readonly history: HistoryService) {}

  async overview(userId: string, now = new Date()): Promise<BillingOverview> {
    return withUserTx(userId, async (tx) => {
      const [me] = await tx
        .select({ plan: usersTable.plan, timeZone: userSettingsTable.timezone })
        .from(usersTable)
        .leftJoin(userSettingsTable, eq(userSettingsTable.userId, usersTable.id))
        .where(eq(usersTable.id, userId));
      if (!me) throw new NotFoundError("user");
      const day = localDateKey(now, me.timeZone ?? "UTC");
      const plans = await tx.select().from(planLimitsTable).orderBy(planLimitsTable.priceAmount);
      const usage = await tx
        .select({ metric: aiUsageTable.metric, count: aiUsageTable.count })
        .from(aiUsageTable)
        .where(and(eq(aiUsageTable.userId, userId), eq(aiUsageTable.day, day)));
      const [sub] = await tx
        .select()
        .from(subscriptionsTable)
        .where(eq(subscriptionsTable.userId, userId))
        .orderBy(desc(subscriptionsTable.createdAt))
        .limit(1);
      const payments = await tx
        .select()
        .from(paymentsTable)
        .where(eq(paymentsTable.userId, userId))
        .orderBy(desc(paymentsTable.paidAt))
        .limit(24);
      const used = (m: string) => usage.find((u) => u.metric === m)?.count ?? 0;
      return {
        plan: me.plan,
        configured: razorpayConfig() !== null,
        plans: plans.map((p) => ({
          plan: p.plan,
          price: p.priceAmount,
          currency: p.currency,
          aiChatPerDay: p.aiChatPerDay,
          aiClassifyPerDay: p.aiClassifyPerDay,
          aiEmbedPerDay: p.aiEmbedPerDay,
        })),
        usageToday: { chat: used("chat"), classify: used("classify"), embed: used("embed") },
        subscription:
          sub && sub.status !== "created"
            ? {
                status: sub.status,
                currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
                cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
              }
            : null,
        payments: payments.map((p) => ({
          id: p.id,
          amount: p.amount,
          currency: p.currency,
          status: p.status,
          paidAt: p.paidAt.toISOString(),
        })),
      };
    });
  }

  /** Creates a Razorpay subscription for Pro and returns what Checkout needs. */
  async startCheckout(userId: string) {
    const config = razorpayConfig();
    const gateway = getRazorpay();
    if (!config || !gateway) throw notConfigured();
    const me = await withUserTx(userId, async (tx) => {
      const [row] = await tx
        .select({
          plan: usersTable.plan,
          email: usersTable.email,
          firstName: usersTable.firstName,
          lastName: usersTable.lastName,
        })
        .from(usersTable)
        .where(eq(usersTable.id, userId));
      const live = await tx
        .select({ status: subscriptionsTable.status })
        .from(subscriptionsTable)
        .where(
          and(
            eq(subscriptionsTable.userId, userId),
            inArray(subscriptionsTable.status, ["authenticated", "active", "pending"]),
          ),
        );
      return row ? { ...row, live: live.length > 0 } : null;
    });
    if (!me) throw new NotFoundError("user");
    if (me.plan === "pro" || me.live) {
      throw new ConflictError("already pro", "You're already on Pro.");
    }
    // Only our own reference goes to Razorpay; the webhook finds the person by the
    // subscription id we store, never by these notes.
    const created = await gateway.createSubscription({
      planId: config.proPlanId,
      totalCount: TOTAL_COUNT,
      notes: { app: "onedesk" },
    });
    if (!/^sub_[A-Za-z0-9]+$/.test(created.id)) throw new ValidationError("bad subscription id");
    await withUserTx(userId, (tx) =>
      tx.insert(subscriptionsTable).values({
        userId,
        razorpaySubscriptionId: created.id,
        status: "created",
      }),
    );
    return {
      subscriptionId: created.id,
      keyId: config.keyId,
      name: "OneDesk",
      description: "OneDesk Pro, monthly",
      prefill: {
        email: me.email,
        name: [me.firstName, me.lastName].filter(Boolean).join(" "),
      },
    };
  }

  /**
   * Checkout says it worked: check the signature against OUR stored subscription id. The
   * plan still changes only by webhook, so this only lets the page say "activating…".
   */
  async confirmCheckout(
    userId: string,
    input: { paymentId: string; subscriptionId: string; signature: string },
  ): Promise<{ status: "activating" | "active" }> {
    const config = razorpayConfig();
    if (!config) throw notConfigured();
    const [sub] = await withUserTx(userId, (tx) =>
      tx
        .select({ status: subscriptionsTable.status })
        .from(subscriptionsTable)
        .where(
          and(
            eq(subscriptionsTable.userId, userId),
            eq(subscriptionsTable.razorpaySubscriptionId, input.subscriptionId),
          ),
        ),
    );
    if (!sub) throw new NotFoundError("subscription");
    if (!verifyCheckoutSignature(config, input)) {
      throw new ValidationError(
        "checkout signature mismatch",
        "We couldn't confirm that payment. If money left your account, it's refunded automatically; otherwise try again.",
      );
    }
    return { status: sub.status === "active" ? "active" : "activating" };
  }

  /** Cancels at the end of the paid month; Pro stays until then (webhook ends it). */
  async cancel(userId: string): Promise<{ currentPeriodEnd: string | null }> {
    const gateway = getRazorpay();
    if (!gateway) throw notConfigured();
    const [sub] = await withUserTx(userId, (tx) =>
      tx
        .select()
        .from(subscriptionsTable)
        .where(
          and(
            eq(subscriptionsTable.userId, userId),
            inArray(subscriptionsTable.status, ["authenticated", "active", "pending"]),
          ),
        )
        .orderBy(desc(subscriptionsTable.createdAt))
        .limit(1),
    );
    if (!sub) throw new NotFoundError("subscription");
    if (sub.cancelAtPeriodEnd) {
      return { currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null };
    }
    await gateway.cancelSubscription(sub.razorpaySubscriptionId, true);
    await withUserTx(userId, async (tx) => {
      await tx
        .update(subscriptionsTable)
        .set({ cancelAtPeriodEnd: true })
        .where(and(eq(subscriptionsTable.id, sub.id), eq(subscriptionsTable.userId, userId)));
      await this.history.log(tx, userId, {
        action: "plan_changed",
        source: "user",
        summary: "Cancelled Pro. It stays on until the end of the paid month.",
        entityType: "subscription",
      });
    });
    return { currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null };
  }

  /**
   * Before an account is deleted: stop every live subscription at once, so nobody is
   * charged for an account that no longer exists. Fails (and so stops the deletion) if
   * Razorpay can't be reached while there is something to stop.
   */
  async stopForDeletion(userId: string): Promise<void> {
    const live = await withUserTx(userId, (tx) =>
      tx
        .select({ id: subscriptionsTable.razorpaySubscriptionId })
        .from(subscriptionsTable)
        .where(
          and(
            eq(subscriptionsTable.userId, userId),
            inArray(subscriptionsTable.status, ["created", "authenticated", "active", "pending"]),
          ),
        ),
    );
    if (live.length === 0) return;
    const gateway = getRazorpay();
    if (!gateway) throw notConfigured();
    for (const sub of live) {
      try {
        await gateway.cancelSubscription(sub.id, false);
      } catch {
        throw new ConflictError(
          "could not stop subscription",
          "We couldn't stop your Pro payments, so your account wasn't deleted. Try again in a minute.",
        );
      }
    }
  }

  /**
   * A verified Razorpay webhook (WebhooksService checked the signature and duplicates).
   * Finds the person by the subscription id WE stored. Returns their id, or null when the
   * event isn't about one of our subscriptions.
   */
  async applyWebhook(event: RazorpayEvent): Promise<string | null> {
    const entity = event.payload?.subscription?.entity;
    if (!entity?.id) return null;
    const subId = entity.id;
    const userId = await withSystemTx(async (tx) => {
      const [sub] = await tx
        .select()
        .from(subscriptionsTable)
        .where(eq(subscriptionsTable.razorpaySubscriptionId, subId))
        .for("update");
      if (!sub) return null;
      const status =
        typeof entity.status === "string" && STATUSES.has(entity.status)
          ? (entity.status as SubStatus)
          : sub.status;
      await tx
        .update(subscriptionsTable)
        .set({
          status,
          ...(typeof entity.current_end === "number"
            ? { currentPeriodEnd: new Date(entity.current_end * 1000) }
            : {}),
        })
        .where(eq(subscriptionsTable.id, sub.id));
      await this.recordPayment(tx, sub, event);
      await this.syncPlan(tx, sub.userId, status);
      return sub.userId;
    });
    // The billing page (and plan badge) refresh at once, without polling (T8.3).
    if (userId) await publish(userId, "billing");
    return userId;
  }

  private async recordPayment(
    tx: Tx,
    sub: typeof subscriptionsTable.$inferSelect,
    event: RazorpayEvent,
  ): Promise<void> {
    const p = event.payload?.payment?.entity;
    if (!p?.id || !/^pay_[A-Za-z0-9]+$/.test(p.id) || typeof p.amount !== "number") return;
    const status =
      p.status === "captured"
        ? "captured"
        : p.status === "failed"
          ? "failed"
          : p.status === "refunded"
            ? "refunded"
            : null;
    if (!status) return;
    await tx
      .insert(paymentsTable)
      .values({
        userId: sub.userId,
        subscriptionId: sub.id,
        razorpayPaymentId: p.id,
        amount: p.amount,
        currency: (p.currency ?? "INR").slice(0, 3).toUpperCase(),
        status,
      })
      .onConflictDoUpdate({ target: paymentsTable.razorpayPaymentId, set: { status } });
  }

  /** Pro while a subscription is active (or retrying); Free once none is. */
  private async syncPlan(tx: Tx, userId: string, status: SubStatus): Promise<void> {
    let next: "free" | "pro" | null = null;
    if (status === "active") next = "pro";
    else if (ENDED.has(status)) {
      const [still] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(subscriptionsTable)
        .where(
          and(
            eq(subscriptionsTable.userId, userId),
            inArray(subscriptionsTable.status, ["active", "pending"]),
          ),
        );
      if ((still?.n ?? 0) === 0) next = "free";
    }
    if (!next) return;
    const changed = await tx
      .update(usersTable)
      .set({ plan: next })
      .where(and(eq(usersTable.id, userId), sql`${usersTable.plan} <> ${next}`))
      .returning({ id: usersTable.id });
    if (changed.length === 0) return;
    await this.history.log(tx, userId, {
      action: "plan_changed",
      source: "system",
      summary: next === "pro" ? "Pro is on. Thank you!" : "Moved to the Free plan.",
      entityType: "subscription",
      metadata: { plan: next },
    });
  }
}

export default BillingService;
