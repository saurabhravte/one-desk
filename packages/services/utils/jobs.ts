/**
 * Background jobs as seen from services (ARCHITECTURE §8). Services only enqueue;
 * apps/api runs the workers with pg-boss and installs the real queue at start-up
 * (`setJobQueue`). Without a queue (tests, scripts) jobs are recorded and dropped.
 */
import { logger } from "@repo/logger";

export const JOB_NAMES = [
  "gmail-import",
  "gmail-send",
  "calendar-import",
  "classify-mail",
  "gmail-sync",
  "calendar-sync",
  "embed-new",
] as const;
export type JobName = (typeof JOB_NAMES)[number];
/** Job data never carries secrets or mail content: who it's for, and row ids. */
export type JobDataMap = {
  "gmail-import": { userId: string };
  /** Sends the draft behind a `scheduled_actions` row once the undo window ends (D84). */
  "gmail-send": { userId: string; actionId: string };
  /** First Calendar import: 30 days back, 180 ahead (T2.6, Phase 4). */
  "calendar-import": { userId: string };
  /** Sorts new inbox mail by priority with the person's AI (T5.2). */
  "classify-mail": { userId: string };
  /** Gmail or Calendar told us something changed (push, T8.1), or the app reopened (T8.4). */
  "gmail-sync": { userId: string };
  "calendar-sync": { userId: string };
  /** Embeds mail and events that have no vector yet, in small batches (T8.7). */
  "embed-new": { userId: string };
};
export type JobData<N extends JobName = JobName> = JobDataMap[N];
export type EnqueueOptions = {
  /** At most one queued/active job per key (e.g. one import per person). */
  singletonKey?: string;
  /** Don't start before this many seconds have passed (the undo-send window). */
  startAfterSeconds?: number;
};

export interface JobQueue {
  /** True when a worker will actually run what's queued (false: recorded and dropped). */
  readonly runsJobs: boolean;
  enqueue<N extends JobName>(name: N, data: JobData<N>, options?: EnqueueOptions): Promise<void>;
}

/**
 * Records jobs instead of running them (tests, and when no worker is running).
 * Tests that run the jobs themselves pass `runsJobs: true`.
 */
export class RecordingQueue implements JobQueue {
  readonly jobs: { name: JobName; data: JobData; options: EnqueueOptions }[] = [];
  readonly runsJobs: boolean;
  constructor(options: { runsJobs?: boolean } = {}) {
    this.runsJobs = options.runsJobs ?? false;
  }
  async enqueue<N extends JobName>(
    name: N,
    data: JobData<N>,
    options: EnqueueOptions = {},
  ): Promise<void> {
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

/**
 * Enqueues, logging (never throwing) on failure, and says whether it worked: most jobs
 * aren't worth failing a request for; a send is (the caller checks).
 */
export async function enqueueJob<N extends JobName>(
  name: N,
  data: JobData<N>,
  options?: EnqueueOptions,
): Promise<boolean> {
  try {
    await queue.enqueue(name, data, options);
    return true;
  } catch (error) {
    logger.error("Could not enqueue job", {
      job: name,
      error: error instanceof Error ? error.name : "unknown",
    });
    return false;
  }
}
