/**
 * HTTP-level auth (T1.23, T1.26, SECURITY §2/§6/§8): Clerk webhooks over the raw
 * body, bearer auth on /trpc and /api, admin-only docs in production.
 */
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { eq, systemDb } from "@repo/database";
import { usersTable } from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { clerkUserEvent, signTestSessionToken, signTestWebhook } from "@repo/services/testing";
import { parseRateLimitConfig } from "@repo/services/utils/rate-limit";
import { userService } from "@repo/trpc/server/services";
import { createHmac } from "node:crypto";
import { setRazorpayConfigForTests } from "@repo/services/clients/razorpay";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseApiEnv } from "./env";
import { requireAdmin } from "./middleware/admin";
import { createApp, type AppOptions } from "./server";

const WEB = "http://localhost:3000";
const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_api").admin;
let server: Server | undefined;

async function start(envOverrides: Record<string, string> = {}, extra: Partial<AppOptions> = {}) {
  const env = parseApiEnv({ WEB_URL: WEB, NODE_ENV: "test", ...envOverrides });
  const app = createApp({ env, rateLimits: parseRateLimitConfig({ NODE_ENV: "test" }), ...extra });
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function seedUser(clerkId: string, role: "user" | "admin" = "user") {
  const { userId } = await userService.upsertFromClerkProfile({
    clerkId,
    email: `${clerkId}@example.test`,
    firstName: null,
    lastName: null,
    imageUrl: null,
  });
  if (role === "admin")
    await systemDb.update(usersTable).set({ role }).where(eq(usersTable.id, userId));
  return userId;
}

beforeEach(async () => {
  await truncateAppTables(adminUrl);
});

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
});

describe("POST /webhooks/clerk", () => {
  const post = (base: string, body: string, headers: Record<string, string>) =>
    fetch(`${base}/webhooks/clerk`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body,
    });

  it("verifies the raw body and processes the event once", async () => {
    const base = await start();
    const { body, headers } = signTestWebhook(clerkUserEvent("user.created", { id: "user_hook" }));
    const first = await post(base, body, headers);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true, status: "processed" });
    expect(
      await systemDb.select().from(usersTable).where(eq(usersTable.clerkId, "user_hook")),
    ).toHaveLength(1);

    const replay = await post(base, body, headers);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ ok: true, status: "skipped" });
  });

  it("keeps the exact bytes (whitespace and key order) for the signature", async () => {
    const base = await start();
    const event = clerkUserEvent("user.created", { id: "user_bytes" });
    const pretty = JSON.stringify(event, null, 2);
    const { headers } = signTestWebhook(event);
    // Signed over the compact body; the pretty one must NOT verify (no re-serialising).
    expect((await post(base, pretty, headers)).status).toBe(401);
  });

  it("answers 401 to a bad signature and creates nothing", async () => {
    const base = await start();
    const { body, headers } = signTestWebhook(clerkUserEvent("user.created", { id: "user_bad" }));
    const res = await post(base, body, { ...headers, "svix-signature": "v1,bm90LWEtc2lnbmF0dXJl" });
    expect(res.status).toBe(401);
    expect(await systemDb.select().from(usersTable)).toHaveLength(0);
  });

  it("answers 401 without Svix headers", async () => {
    const base = await start();
    expect((await post(base, "{}", {})).status).toBe(401);
  });

  it("refuses bodies over 1 MB", async () => {
    const base = await start();
    const res = await post(base, "x".repeat(1_100_000), {});
    expect(res.status).toBe(413);
  });
});

describe("POST /webhooks/razorpay", () => {
  const secret = "webhook_secret_for_tests";
  const post = (base: string, body: string, headers: Record<string, string>) =>
    fetch(`${base}/webhooks/razorpay`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body,
    });
  afterEach(() => setRazorpayConfigForTests(undefined));

  it("answers 503 while billing isn't set up, so Razorpay keeps the event", async () => {
    setRazorpayConfigForTests(null);
    const base = await start();
    expect((await post(base, "{}", {})).status).toBe(503);
  });

  it("checks the signature over the exact bytes, then accepts each event once", async () => {
    setRazorpayConfigForTests({
      keyId: "rzp_test_ABC123",
      keySecret: "key_secret_for_tests",
      webhookSecret: secret,
      proPlanId: "plan_PRO1",
    });
    const base = await start();
    const body = JSON.stringify({ event: "payment.authorized", payload: {} });
    const sig = createHmac("sha256", secret).update(body).digest("hex");
    expect((await post(base, body, { "x-razorpay-signature": "ab".repeat(32) })).status).toBe(401);
    expect(
      (await post(base, ` ${body}`, { "x-razorpay-signature": sig, "x-razorpay-event-id": "e1" }))
        .status,
    ).toBe(401);
    const ok = await post(base, body, { "x-razorpay-signature": sig, "x-razorpay-event-id": "e1" });
    expect(await ok.json()).toEqual({ ok: true, status: "skipped" });
    const again = await post(base, body, {
      "x-razorpay-signature": sig,
      "x-razorpay-event-id": "e1",
    });
    expect(again.status).toBe(200);
  });
});

describe("bearer auth over HTTP", () => {
  it("/trpc answers 401 without a token and 200 with one", async () => {
    const base = await start();
    await seedUser("user_http");
    const anon = await fetch(`${base}/trpc/auth.me`, { headers: { origin: WEB } });
    expect(anon.status).toBe(401);

    const token = signTestSessionToken({ sub: "user_http" });
    const res = await fetch(`${base}/trpc/auth.me`, {
      headers: { origin: WEB, authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { data: { user: { email: string } } } };
    expect(body.result.data.user.email).toBe("user_http@example.test");
  });

  it("/api (OpenAPI) answers 401 to a forged token", async () => {
    const base = await start();
    const res = await fetch(`${base}/api/auth/me`, {
      headers: { authorization: `Bearer ${signTestSessionToken({ forged: true })}` },
    });
    expect(res.status).toBe(401);
  });
});

describe("API docs in production", () => {
  const production = {
    NODE_ENV: "production",
    SCALAR_DOCS_ENABLED: "true",
    BASE_URL: "https://api.onedesk.test",
  };

  it("stay closed when no admin check is configured", async () => {
    const base = await start(production);
    expect((await fetch(`${base}/openapi.json`)).status).toBe(404);
  });

  it("are hidden from anonymous and non-admin users", async () => {
    const base = await start(production, { docsAccess: requireAdmin });
    await seedUser("user_plain");
    expect((await fetch(`${base}/openapi.json`)).status).toBe(404);
    const token = signTestSessionToken({ sub: "user_plain" });
    expect(
      (await fetch(`${base}/openapi.json`, { headers: { authorization: `Bearer ${token}` } }))
        .status,
    ).toBe(404);
    expect((await fetch(`${base}/docs?access_token=${token}`)).status).toBe(404);
  });

  it("open for an admin, with the document embedded in the page", async () => {
    const base = await start(production, { docsAccess: requireAdmin });
    await seedUser("user_admin", "admin");
    const token = signTestSessionToken({ sub: "user_admin" });
    const json = await fetch(`${base}/openapi.json`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(json.status).toBe(200);
    const page = await fetch(`${base}/docs?access_token=${token}`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("OneDesk API");
  });
});
