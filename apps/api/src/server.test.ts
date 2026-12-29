import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { parseRateLimitConfig } from "@repo/services/utils/rate-limit";
import { parseApiEnv } from "./env";
import { createApp } from "./server";

const WEB = "http://localhost:3000";
let server: Server | undefined;

async function start(
  envOverrides: Record<string, string> = {},
  limits: Record<string, string> = {},
) {
  const env = parseApiEnv({ WEB_URL: WEB, NODE_ENV: "test", ...envOverrides });
  const app = createApp({ env, rateLimits: parseRateLimitConfig({ NODE_ENV: "test", ...limits }) });
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
});

describe("API hardening", () => {
  it("sends strict security headers and no x-powered-by", async () => {
    const base = await start();
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cross-origin-resource-policy")).toBe("same-site");
    expect(res.headers.get("x-powered-by")).toBeNull();
    expect(res.headers.get("strict-transport-security")).toBeNull(); // HSTS only in production
  });

  it("sends HSTS in production", async () => {
    const base = await start({ NODE_ENV: "production" });
    const res = await fetch(`${base}/health`);
    expect(res.headers.get("strict-transport-security")).toContain("max-age=31536000");
  });

  it("allows CORS only from WEB_URL, without credentials", async () => {
    const base = await start();
    const preflight = (origin: string) =>
      fetch(`${base}/trpc/health.getHealth`, {
        method: "OPTIONS",
        headers: {
          origin,
          "access-control-request-method": "POST",
          "access-control-request-headers": "authorization,content-type",
        },
      });

    const allowed = await preflight(WEB);
    expect(allowed.headers.get("access-control-allow-origin")).toBe(WEB);
    expect(allowed.headers.get("access-control-allow-headers")).toContain("authorization");
    expect(allowed.headers.get("access-control-allow-credentials")).toBeNull();
    expect(allowed.headers.get("access-control-max-age")).toBe("600");

    const denied = await preflight("https://evil.example");
    expect(denied.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("lets the assistant's streaming requests through CORS", async () => {
    const base = await start();
    const preflight = await fetch(`${base}/trpc/ai.sendStream?batch=1`, {
      method: "OPTIONS",
      headers: {
        origin: WEB,
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization,content-type,trpc-accept",
      },
    });
    expect(preflight.headers.get("access-control-allow-origin")).toBe(WEB);
    expect(preflight.headers.get("access-control-allow-headers")).toContain("trpc-accept");
  });

  it("rejects bodies over 1 MB and malformed JSON with plain JSON errors", async () => {
    const base = await start();
    const big = await fetch(`${base}/trpc/health.getHealth`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ blob: "x".repeat(1_100_000) }),
    });
    expect(big.status).toBe(413);
    expect(await big.json()).toEqual({
      error: { code: "PAYLOAD_TOO_LARGE", message: "That request is too large." },
    });

    const bad = await fetch(`${base}/api/health`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    expect(bad.status).toBe(400);
    const text = await bad.text();
    expect(text).not.toMatch(/at .*\(.*\.ts:\d+/); // no stack traces
  });

  it("gives every response a request id and keeps a valid incoming one", async () => {
    const base = await start();
    const fresh = await fetch(`${base}/health`);
    expect(fresh.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
    const kept = await fetch(`${base}/health`, { headers: { "x-request-id": "proxy-req-12345" } });
    expect(kept.headers.get("x-request-id")).toBe("proxy-req-12345");
    const replaced = await fetch(`${base}/health`, {
      headers: { "x-request-id": "bad id with spaces" },
    });
    expect(replaced.headers.get("x-request-id")).not.toContain("bad id");
  });

  it("answers unknown routes with a JSON 404", async () => {
    const base = await start();
    const res = await fetch(`${base}/nope`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "NOT_FOUND", message: "Not found." } });
  });

  it("serves API docs in development and hides them in production by default", async () => {
    const dev = await start({ NODE_ENV: "development" });
    expect((await fetch(`${dev}/openapi.json`)).status).toBe(200);
    const docs = await fetch(`${dev}/docs`);
    expect(docs.status).toBe(200);
    expect(docs.headers.get("content-security-policy")).toContain("cdn.jsdelivr.net");
    await new Promise<void>((resolve) => server?.close(() => resolve()));

    const prod = await start({ NODE_ENV: "production" });
    expect((await fetch(`${prod}/openapi.json`)).status).toBe(404);
    expect((await fetch(`${prod}/docs`)).status).toBe(404);
    await new Promise<void>((resolve) => server?.close(() => resolve()));

    // Enabled in production without an admin check → still closed.
    const prodEnabled = await start({ NODE_ENV: "production", SCALAR_DOCS_ENABLED: "true" });
    expect((await fetch(`${prodEnabled}/openapi.json`)).status).toBe(404);
  });

  it("rate-limits per IP with a friendly 429", async () => {
    const base = await start({}, { RATE_LIMIT_IP_PER_MIN: "3" });
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++)
      statuses.push((await fetch(`${base}/trpc/health.getHealth`)).status);
    expect(statuses.slice(0, 3)).toEqual([200, 200, 200]);
    expect(statuses[3]).toBe(429);
    const res = await fetch(`${base}/trpc/health.getHealth`);
    expect(await res.json()).toEqual({
      error: {
        code: "TOO_MANY_REQUESTS",
        message: "Too many requests. Wait a minute and try again.",
      },
    });
    expect(res.headers.get("ratelimit-policy") ?? res.headers.get("ratelimit")).toBeTruthy();
  });
});
