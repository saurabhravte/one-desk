import type { Options } from "express-rate-limit";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDatabase } from "@repo/database";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { RateLimitedError } from "./errors";
import { createUserRateLimiter, parseRateLimitConfig, PostgresRateLimitStore } from "./rate-limit";

const urls = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services");

beforeEach(async () => {
  await truncateAppTables(urls.admin);
});

afterAll(async () => {
  await closeDatabase();
});

describe("rate-limit config", () => {
  it("uses the SECURITY §7 defaults", () => {
    const config = parseRateLimitConfig({});
    expect(config.user.ai).toEqual({ limit: 20, windowMs: 60_000 });
    expect(config.user.aiDaily).toEqual({ limit: 300, windowMs: 86_400_000 });
    expect(config.user.sensitive.limit).toBe(10);
    expect(config.user.default.limit).toBe(300);
    expect(config.ip.webhook.limit).toBe(600);
    expect(config.production).toBe(false);
  });

  it("rejects nonsense values clearly", () => {
    expect(() => parseRateLimitConfig({ RATE_LIMIT_AI_PER_MIN: "lots" })).toThrow(
      /RATE_LIMIT_AI_PER_MIN/,
    );
  });
});

describe("per-user limiter", () => {
  it("throws a friendly RateLimitedError after the limit", async () => {
    const limiter = createUserRateLimiter(
      "ai",
      parseRateLimitConfig({ RATE_LIMIT_AI_PER_MIN: "2" }),
    );
    await limiter.consume("user-1");
    await limiter.consume("user-1");
    const error = await limiter.consume("user-1").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RateLimitedError);
    expect((error as RateLimitedError).userMessage).toMatch(/Wait a minute/);
    // Another user has their own budget.
    await expect(limiter.consume("user-2")).resolves.toBeUndefined();
  });
});

describe("PostgresRateLimitStore", () => {
  it("counts hits per key across store instances (as several API servers would)", async () => {
    const a = new PostgresRateLimitStore("test");
    const b = new PostgresRateLimitStore("test");
    a.init({ windowMs: 60_000 } as Options);
    b.init({ windowMs: 60_000 } as Options);
    expect((await a.increment("ip-1")).totalHits).toBe(1);
    expect((await b.increment("ip-1")).totalHits).toBe(2);
    expect((await a.increment("ip-2")).totalHits).toBe(1);
    const info = await b.increment("ip-1");
    expect(info.totalHits).toBe(3);
    expect(info.resetTime?.getTime()).toBeGreaterThan(Date.now());
  });

  it("starts a new window once the old one has expired", async () => {
    const store = new PostgresRateLimitStore("short");
    store.init({ windowMs: 50 } as Options);
    await store.increment("k");
    await store.increment("k");
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect((await store.increment("k")).totalHits).toBe(1);
  });

  it("supports decrement and reset", async () => {
    const store = new PostgresRateLimitStore("ops");
    store.init({ windowMs: 60_000 } as Options);
    await store.increment("k");
    await store.increment("k");
    await store.decrement("k");
    expect((await store.increment("k")).totalHits).toBe(2);
    await store.resetKey("k");
    expect((await store.increment("k")).totalHits).toBe(1);
  });
});
