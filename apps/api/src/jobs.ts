import { logger } from "@repo/logger";
import { JOB_NAMES, setJobQueue, type JobData, type JobName } from "@repo/services/utils/jobs";
import { PgBoss } from "pg-boss";
import { z } from "zod";

/**
 * Background jobs (ARCHITECTURE §8, D81): pg-boss in its own `pgboss` schema, run
 * inside apps/api with the app_system role. Services enqueue through the JobQueue
 * interface; this file connects it to pg-boss and runs the workers.
 *
 * Every queue is `stately` with a singletonKey: at most one job waiting and one running
 * per key (per person for imports, per send for sends). Job data is ids only, checked
 * against a schema before use. One system job, `mail-uploads-cleanup`, runs hourly.
 */
export type JobHandlers = { [N in JobName]: (data: JobData<N>) => Promise<unknown> };

const QUEUE_OPTIONS: Record<
  JobName,
  { retryLimit: number; retryDelay: number; expireInSeconds: number }
> = {
  // 2,000 messages at ~5 requests at a time fits well inside 30 minutes.
  "gmail-import": { retryLimit: 3, retryDelay: 60, expireInSeconds: 30 * 60 },
  // A send is one Gmail call. It only throws when woken before it's due, so retry soon.
  "gmail-send": { retryLimit: 5, retryDelay: 5, expireInSeconds: 2 * 60 },
  // 211 days of events is a few pages of 250: minutes at most.
  "calendar-import": { retryLimit: 3, retryDelay: 60, expireInSeconds: 10 * 60 },
  // 20 short AI calls; a failure is retried once, the next sync queues the rest anyway.
  "classify-mail": { retryLimit: 1, retryDelay: 30, expireInSeconds: 5 * 60 },
  // Quick syncs after push or reopening (T8.1, T8.4); the next one catches up anyway.
  "gmail-sync": { retryLimit: 2, retryDelay: 30, expireInSeconds: 5 * 60 },
  "calendar-sync": { retryLimit: 2, retryDelay: 30, expireInSeconds: 5 * 60 },
  // Up to 256 items per run in four AI calls (T8.7).
  "embed-new": { retryLimit: 1, retryDelay: 60, expireInSeconds: 10 * 60 },
};

const DATA_SCHEMAS: { [N in JobName]: z.ZodType<JobData<N>> } = {
  "gmail-import": z.object({ userId: z.uuid() }),
  "gmail-send": z.object({ userId: z.uuid(), actionId: z.uuid() }),
  "calendar-import": z.object({ userId: z.uuid() }),
  "classify-mail": z.object({ userId: z.uuid() }),
  "gmail-sync": z.object({ userId: z.uuid() }),
  "calendar-sync": z.object({ userId: z.uuid() }),
  "embed-new": z.object({ userId: z.uuid() }),
};

/** Hourly: removes attachment uploads older than a day (D85). */
export const CLEANUP_JOB = "mail-uploads-cleanup";
const CLEANUP_CRON = "17 * * * *";

export async function startJobs(options: {
  connectionString: string;
  handlers: JobHandlers;
  /** System job run on a schedule; omitted in tests. */
  cleanup?: () => Promise<unknown>;
  /** Seconds between polls when idle (tests use less). */
  pollingIntervalSeconds?: number;
}): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString: options.connectionString,
    schema: "pgboss",
    application_name: "onedesk-jobs",
    max: 4,
  });
  boss.on("error", (error: Error) => logger.error("Job runner error", { error: error.message }));
  await boss.start();
  const polling = { batchSize: 1, pollingIntervalSeconds: options.pollingIntervalSeconds ?? 2 };

  for (const name of JOB_NAMES) {
    await boss.createQueue(name, {
      policy: "stately",
      retryLimit: QUEUE_OPTIONS[name].retryLimit,
      retryDelay: QUEUE_OPTIONS[name].retryDelay,
      retryBackoff: true,
      expireInSeconds: QUEUE_OPTIONS[name].expireInSeconds,
    });
    await boss.work(name, polling, async ([job]) => {
      if (!job) return;
      const data = DATA_SCHEMAS[name].parse(job.data);
      const started = Date.now();
      await (options.handlers[name] as (d: typeof data) => Promise<unknown>)(data);
      logger.info("Job finished", { job: name, ms: Date.now() - started });
    });
  }

  if (options.cleanup) {
    const cleanup = options.cleanup;
    await boss.createQueue(CLEANUP_JOB, { policy: "singleton", retryLimit: 1 });
    await boss.schedule(CLEANUP_JOB, CLEANUP_CRON);
    await boss.work(CLEANUP_JOB, polling, async () => {
      const removed = await cleanup();
      logger.info("Job finished", { job: CLEANUP_JOB, removed });
    });
  }

  setJobQueue({
    runsJobs: true,
    async enqueue(name, data, enqueueOptions = {}) {
      await boss.send(name, DATA_SCHEMAS[name].parse(data) as object, {
        ...(enqueueOptions.singletonKey ? { singletonKey: enqueueOptions.singletonKey } : {}),
        ...(enqueueOptions.startAfterSeconds
          ? { startAfter: enqueueOptions.startAfterSeconds }
          : {}),
      });
    },
  });
  logger.info("Job runner started", { queues: JOB_NAMES.length });
  return boss;
}
