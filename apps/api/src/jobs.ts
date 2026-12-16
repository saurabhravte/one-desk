import { logger } from "@repo/logger";
import { JOB_NAMES, setJobQueue, type JobData, type JobName } from "@repo/services/utils/jobs";
import { PgBoss } from "pg-boss";
import { z } from "zod";

/**
 * Background jobs (ARCHITECTURE §8, D81): pg-boss in its own `pgboss` schema, run
 * inside apps/api with the app_system role. Services enqueue through the JobQueue
 * interface; this file connects it to pg-boss and runs the workers.
 *
 * Every queue is `stately` with a per-person singletonKey: at most one job waiting and
 * one running per person. Jobs carry only `{ userId }`, checked before use.
 */
export type JobHandlers = Record<JobName, (data: JobData) => Promise<unknown>>;

const QUEUE_OPTIONS: Record<JobName, { retryLimit: number; expireInSeconds: number }> = {
  // 2,000 messages at ~5 requests at a time fits well inside 30 minutes.
  "gmail-import": { retryLimit: 3, expireInSeconds: 30 * 60 },
};

const jobDataSchema = z.object({ userId: z.uuid() });

export async function startJobs(options: {
  connectionString: string;
  handlers: JobHandlers;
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

  for (const name of JOB_NAMES) {
    await boss.createQueue(name, {
      policy: "stately",
      retryLimit: QUEUE_OPTIONS[name].retryLimit,
      retryDelay: 60,
      retryBackoff: true,
      expireInSeconds: QUEUE_OPTIONS[name].expireInSeconds,
    });
    await boss.work<JobData>(
      name,
      { batchSize: 1, pollingIntervalSeconds: options.pollingIntervalSeconds ?? 2 },
      async ([job]) => {
        if (!job) return;
        const data = jobDataSchema.parse(job.data);
        const started = Date.now();
        await options.handlers[name](data);
        logger.info("Job finished", { job: name, ms: Date.now() - started });
      },
    );
  }

  setJobQueue({
    async enqueue(name, data, enqueueOptions = {}) {
      await boss.send(name, jobDataSchema.parse(data), {
        ...(enqueueOptions.singletonKey ? { singletonKey: enqueueOptions.singletonKey } : {}),
      });
    },
  });
  logger.info("Job runner started", { queues: JOB_NAMES.length });
  return boss;
}