/**
 * Razorpay (billing, T7.5b, D22): plain `fetch` with HTTP Basic auth, no SDK, like the AI
 * clients (D92). The only file that knows Razorpay's URLs and signature formulas.
 * Secrets stay in this process: never logged, never returned.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../env";
import { UpstreamError } from "../utils/errors";

const API = "https://api.razorpay.com/v1";

export type RazorpayConfig = {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  proPlanId: string;
};

let configOverride: RazorpayConfig | null | undefined;

/** The settings, or null when billing isn't set up on this server. */
export function razorpayConfig(): RazorpayConfig | null {
  if (configOverride !== undefined) return configOverride;
  if (
    !env.RAZORPAY_KEY_ID ||
    !env.RAZORPAY_KEY_SECRET ||
    !env.RAZORPAY_WEBHOOK_SECRET ||
    !env.RAZORPAY_PRO_PLAN_ID
  ) {
    return null;
  }
  return {
    keyId: env.RAZORPAY_KEY_ID,
    keySecret: env.RAZORPAY_KEY_SECRET,
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
    proPlanId: env.RAZORPAY_PRO_PLAN_ID,
  };
}

export type RazorpaySubscription = {
  id: string;
  status: string;
  current_end?: number | null;
  plan_id?: string;
};

export type RazorpayGateway = {
  createSubscription(input: {
    planId: string;
    totalCount: number;
    notes: Record<string, string>;
  }): Promise<RazorpaySubscription>;
  cancelSubscription(id: string, atCycleEnd: boolean): Promise<RazorpaySubscription>;
};

function hmacHex(secret: string, message: string | Buffer): string {
  return createHmac("sha256", secret).update(message).digest("hex");
}

function sameHex(expected: string, received: string): boolean {
  if (!/^[0-9a-f]+$/i.test(received)) return false;
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(received, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Checkout's answer after the first payment: HMAC-SHA256 of
 * `razorpay_payment_id + "|" + subscription_id` with the key secret. The subscription id
 * must be OUR stored one, not the one Checkout sends back.
 */
export function verifyCheckoutSignature(
  config: Pick<RazorpayConfig, "keySecret">,
  input: { paymentId: string; subscriptionId: string; signature: string },
): boolean {
  return sameHex(
    hmacHex(config.keySecret, `${input.paymentId}|${input.subscriptionId}`),
    input.signature,
  );
}

/** Webhooks: `X-Razorpay-Signature` = HMAC-SHA256 of the RAW body with the webhook secret. */
export function verifyWebhookSignature(
  config: Pick<RazorpayConfig, "webhookSecret">,
  rawBody: string | Buffer,
  signature: string,
): boolean {
  return sameHex(hmacHex(config.webhookSecret, rawBody), signature);
}

export function createRazorpayGateway(
  config: Pick<RazorpayConfig, "keyId" | "keySecret">,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): RazorpayGateway {
  const auth = `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString("base64")}`;
  async function post<T>(path: string, body: unknown): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(`${API}${path}`, {
        method: "POST",
        headers: { Authorization: auth, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new UpstreamError("Razorpay");
    }
    if (!response.ok) throw new UpstreamError("Razorpay");
    return (await response.json()) as T;
  }
  return {
    createSubscription: ({ planId, totalCount, notes }) =>
      post<RazorpaySubscription>("/subscriptions", {
        plan_id: planId,
        total_count: totalCount,
        quantity: 1,
        customer_notify: 1,
        notes,
      }),
    cancelSubscription: (id, atCycleEnd) =>
      post<RazorpaySubscription>(`/subscriptions/${encodeURIComponent(id)}/cancel`, {
        cancel_at_cycle_end: atCycleEnd ? 1 : 0,
      }),
  };
}

let override: RazorpayGateway | null = null;

/** The gateway for this server's keys (or the test fake). Null when billing isn't set up. */
export function getRazorpay(): RazorpayGateway | null {
  if (override) return override;
  const config = razorpayConfig();
  return config ? createRazorpayGateway(config) : null;
}

export function setRazorpayForTests(gateway: RazorpayGateway | null): void {
  override = gateway;
}

/** Tests: pretend these keys are set (or not); `undefined` goes back to the env. */
export function setRazorpayConfigForTests(config: RazorpayConfig | null | undefined): void {
  configOverride = config;
}
