/**
 * Corsair Hub delivery at /api/corsair (T2.2, D6): only the signed POST on the base
 * path is served, with the body byte-for-byte; Corsair's unauthenticated management
 * routes are never reachable; a forged delivery is refused by Corsair itself.
 */
import { randomBytes } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  createCorsairGateway,
  setCorsairForTests,
  type CorsairGateway,
} from "@repo/services/clients/corsair";
import { createFakeCalendar, createFakeMailbox } from "@repo/services/fake-corsair";
import { parseRateLimitConfig } from "@repo/services/utils/rate-limit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseApiEnv } from "./env";
import { createApp } from "./server";

let server: Server | undefined;

async function start(): Promise<string> {
  const env = parseApiEnv({ WEB_URL: "http://localhost:3000", NODE_ENV: "test" });
  const app = createApp({ env, rateLimits: parseRateLimitConfig({ NODE_ENV: "test" }) });
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
  setCorsairForTests(undefined);
});

function fakeGateway(onDelivery: (raw: string) => void): CorsairGateway {
  return {
    gmail: createFakeMailbox().gateway,
    calendar: createFakeCalendar().gateway,
    connectionStatus: vi.fn(),
    createConnectLink: vi.fn(),
    disconnect: vi.fn(),
    accountEmail: vi.fn(),
    deliveryHandler: () => (req, res) => {
      const raw = (req as unknown as { rawBody: Buffer }).rawBody.toString("utf8");
      onDelivery(raw);
      res.status(200).send(JSON.stringify({ ok: true }));
      return Promise.resolve();
    },
  };
}

const MANAGEMENT_PATHS = [
  "/tenants",
  "/connection-status",
  "/connect/links",
  "/plugins",
  "/call",
  "/t1/gmail/call/messages.send",
  "/t1/gmail/db/messages/list",
];

describe("Corsair delivery route", () => {
  it("answers 503 when this server has no Corsair keys", async () => {
    setCorsairForTests(null);
    const base = await start();
    const res = await fetch(`${base}/api/corsair`, {
      method: "POST",
      body: "{}",
      headers: { "content-type": "application/json" },
    });
    expect(res.status).toBe(503);
  });

  it("passes the Hub's body through byte-for-byte (signatures cover the exact bytes)", async () => {
    let received = "";
    setCorsairForTests(fakeGateway((raw) => (received = raw)));
    const base = await start();
    const body = '{ "type":"oauth_tokens",  "n": 1.50 }';
    const res = await fetch(`${base}/api/corsair`, {
      method: "POST",
      body,
      headers: { "content-type": "application/json" },
    });
    expect(res.status).toBe(200);
    expect(received).toBe(body);
  });

  it.each(MANAGEMENT_PATHS)("never exposes the management route %s", async (path) => {
    const onDelivery = vi.fn();
    setCorsairForTests(fakeGateway(onDelivery));
    const base = await start();
    for (const method of ["GET", "POST"]) {
      const res = await fetch(`${base}/api/corsair${path}`, {
        method,
        ...(method === "POST"
          ? { body: "{}", headers: { "content-type": "application/json" } }
          : {}),
      });
      expect(res.status, `${method} ${path}`).toBe(404);
    }
    expect(onDelivery).not.toHaveBeenCalled();
  });

  it("serves only POST on the base path", async () => {
    setCorsairForTests(fakeGateway(vi.fn()));
    const base = await start();
    expect((await fetch(`${base}/api/corsair`)).status).toBe(404);
  });

  it("lets the real Corsair refuse a forged delivery", async () => {
    setCorsairForTests(
      createCorsairGateway({
        kek: randomBytes(32).toString("base64"),
        projectApiKey: "ck_dev_onedesk_api_tests",
        signingSecret: randomBytes(24).toString("base64"),
      }),
    );
    const base = await start();
    const res = await fetch(`${base}/api/corsair`, {
      method: "POST",
      body: JSON.stringify({
        type: "oauth_tokens",
        plugin: "gmail",
        tenantId: "x",
        accessToken: "y",
      }),
      headers: { "content-type": "application/json", "x-corsair-signature": "forged" },
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });
});
