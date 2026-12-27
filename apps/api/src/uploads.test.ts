/**
 * POST /uploads/attachments (D85) over HTTP: signed-in only, the owner comes from the
 * token, raw bytes arrive intact, 10 MB is the most, and CORS lets the web app send
 * the file-name header.
 */
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { randomBytes } from "node:crypto";
import { eq, systemDb } from "@repo/database";
import { MAIL_UPLOAD_MAX_BYTES, mailUploadsTable } from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { signTestSessionToken } from "@repo/services/testing";
import { parseRateLimitConfig } from "@repo/services/utils/rate-limit";
import { userService } from "@repo/trpc/server/services";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseApiEnv } from "./env";
import { createApp } from "./server";
import { UPLOADS_PATH } from "./uploads";

const WEB = "http://localhost:3000";
const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_api").admin;
let server: Server | undefined;

async function start() {
  const env = parseApiEnv({ WEB_URL: WEB, NODE_ENV: "test" });
  const app = createApp({ env, rateLimits: parseRateLimitConfig({ NODE_ENV: "test" }) });
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}${UPLOADS_PATH}`;
}

async function seedUser(clerkId: string) {
  const { userId } = await userService.upsertFromClerkProfile({
    clerkId,
    email: `${clerkId}@example.test`,
    firstName: null,
    lastName: null,
    imageUrl: null,
  });
  return userId;
}

const upload = (url: string, body: Buffer, headers: Record<string, string> = {}) =>
  fetch(url, {
    method: "POST",
    headers: {
      origin: WEB,
      "content-type": "application/pdf",
      "x-file-name": encodeURIComponent("बजट report.pdf"),
      ...headers,
    },
    body: new Uint8Array(body),
  });

beforeEach(async () => {
  await truncateAppTables(adminUrl);
});

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
});

describe("POST /uploads/attachments", () => {
  it("stores the file for the signed-in person, byte for byte", async () => {
    const url = await start();
    const userId = await seedUser("user_up");
    const bytes = randomBytes(200_000);
    const res = await upload(url, bytes, {
      authorization: `Bearer ${signTestSessionToken({ sub: "user_up" })}`,
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { id: string; filename: string; size: number };
    expect(body).toMatchObject({
      filename: "बजट report.pdf",
      mimeType: "application/pdf",
      size: bytes.length,
    });
    const [row] = await systemDb
      .select()
      .from(mailUploadsTable)
      .where(eq(mailUploadsTable.id, body.id));
    expect(row?.userId).toBe(userId);
    expect(row?.data.equals(bytes)).toBe(true);
  });

  it("answers 401 without a valid token, and stores nothing", async () => {
    const url = await start();
    expect((await upload(url, Buffer.from("x"))).status).toBe(401);
    const forged = await upload(url, Buffer.from("x"), {
      authorization: `Bearer ${signTestSessionToken({ forged: true })}`,
    });
    expect(forged.status).toBe(401);
    expect(await systemDb.select().from(mailUploadsTable)).toEqual([]);
  });

  it("refuses files over 10 MB and empty files, in plain words", async () => {
    const url = await start();
    await seedUser("user_up");
    const auth = { authorization: `Bearer ${signTestSessionToken({ sub: "user_up" })}` };
    const big = await upload(url, Buffer.alloc(MAIL_UPLOAD_MAX_BYTES + 1), auth);
    expect(big.status).toBe(413);
    const empty = await upload(url, Buffer.alloc(0), auth);
    expect(empty.status).toBe(400);
    expect(((await empty.json()) as { error: { message: string } }).error.message).toBe(
      "That file is empty.",
    );
    const badName = await upload(url, Buffer.from("x"), { ...auth, "x-file-name": "%E0%A4%A" });
    expect(badName.status).toBe(400);
  });

  it("lets the web app send the file-name header across origins (CORS)", async () => {
    const url = await start();
    const preflight = await fetch(url, {
      method: "OPTIONS",
      headers: {
        origin: WEB,
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization,content-type,x-file-name",
      },
    });
    expect(preflight.headers.get("access-control-allow-origin")).toBe(WEB);
    expect(preflight.headers.get("access-control-allow-headers")).toContain("x-file-name");
    const other = await fetch(url, {
      method: "OPTIONS",
      headers: { origin: "https://evil.example", "access-control-request-method": "POST" },
    });
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
  });
});
