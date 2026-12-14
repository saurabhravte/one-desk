/**
 * Background jobs as seen from services (ARCHITECTURE §8). Services only enqueue;
 * apps/api runs the workers with pg-boss and installs the real queue at start-up
 * (`setJobQueue`). Without a queue (tests, scripts) jobs are recorded and dropped.
 */
import { logger } from "@repo/logger";

export const JOB_NAMES = ["gmail-import"] as const;
export type JobName = (typeof JOB_NAMES)[number];
/** Job data never carries secrets or mail content: just who it's for. */
export type JobData = { userId: string };
export type EnqueueOptions = {
  /** At most one queued/active job per key (e.g. one import per person). */
  singletonKey?: string;
};

export interface JobQueue {
  enqueue(name: JobName, data: JobData, options?: EnqueueOptions): Promise<void>;
}

/** Records jobs instead of running them (tests, and when no worker is running). */
export class RecordingQueue implements JobQueue {
  readonly jobs: { name: JobName; data: JobData; options: EnqueueOptions }[] = [];
  async enqueue(name: JobName, data: JobData, options: EnqueueOptions = {}): Promise<void> {
    this.jobs.push({ name, data, options });
  }
}

let queue: JobQueue = new RecordingQueue();

export function setJobQueue(next: JobQueue): void {
  queue = next;
}

export function getJobQueue(): JobQueue {
  return queue;
}

/** Enqueues, logging (never throwing) on failure: a job is never worth failing a request for. */
export async function enqueueJob(
  name: JobName,
  data: JobData,
  options?: EnqueueOptions,
): Promise<void> {
  try {
    await queue.enqueue(name, data, options);
  } catch (error) {
    logger.error("Could not enqueue job", {
      job: name,
      error: error instanceof Error ? error.name : "unknown",
    });
  }
}
