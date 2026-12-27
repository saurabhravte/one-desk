/**
 * The job runner (D81) against the test database with the real pg-boss: jobs queued
 * through the services' interface run their handler, one at a time per person, a
 * delayed send waits for its undo window, and bad job data never reaches a handler.
 */
import { randomUUID } from "node:crypto";
import { enqueueJob, getJobQueue, RecordingQueue, setJobQueue } from "@repo/services/utils/jobs";
import type { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startJobs } from "./jobs";

const handler = vi.fn<(data: { userId: string }) => Promise<void>>(async () => undefined);
const send = vi.fn<(data: { userId: string; actionId: string }) => Promise<void>>(
  async () => undefined,
);
let boss: PgBoss;

beforeAll(async () => {
  boss = await startJobs({
    connectionString: process.env.DATABASE_SYSTEM_URL!,
    handlers: {
      "gmail-import": handler,
      "gmail-send": send,
      "calendar-import": handler,
      "classify-mail": handler,
      "gmail-sync": handler,
      "calendar-sync": handler,
      "embed-new": handler,
    },
    pollingIntervalSeconds: 0.5,
  });
}, 30_000);

afterAll(async () => {
  await boss.stop({ graceful: false, timeout: 2_000 });
  setJobQueue(new RecordingQueue());
});

describe("background jobs", () => {
  it("runs a queued Gmail import with just the person's id", async () => {
    const userId = randomUUID();
    await enqueueJob("gmail-import", { userId }, { singletonKey: `gmail-import:${userId}` });
    await vi.waitFor(() => expect(handler).toHaveBeenCalledWith({ userId }), { timeout: 15_000 });
  }, 20_000);

  it("keeps at most one waiting import per person", async () => {
    const userId = randomUUID();
    const key = `gmail-import:${userId}`;
    const first = await boss.send(
      "gmail-import",
      { userId },
      { singletonKey: key, startAfter: 60 },
    );
    const second = await boss.send(
      "gmail-import",
      { userId },
      { singletonKey: key, startAfter: 60 },
    );
    expect(first).toBeTruthy();
    expect(second).toBeNull();
  });

  it("says it runs jobs, so sends can be scheduled", () => {
    expect(getJobQueue().runsJobs).toBe(true);
  });

  it("holds a send until its undo window has passed", async () => {
    const data = { userId: randomUUID(), actionId: randomUUID() };
    const queuedAt = Date.now();
    await enqueueJob("gmail-send", data, {
      startAfterSeconds: 2,
      singletonKey: `gmail-send:${data.actionId}`,
    });
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(data), { timeout: 15_000 });
    expect(Date.now() - queuedAt).toBeGreaterThanOrEqual(1_900);
  }, 20_000);

  it("refuses job data that isn't just ids", async () => {
    await expect(enqueueJob("gmail-import", { userId: "not-a-uuid" })).resolves.toBe(false);
    await expect(
      enqueueJob("gmail-send", { userId: randomUUID(), actionId: "../x" }),
    ).resolves.toBe(false);
    await new Promise((r) => setTimeout(r, 1500));
    expect(handler).not.toHaveBeenCalledWith({ userId: "not-a-uuid" });
  });
});
