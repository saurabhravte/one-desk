/**
 * Keeping OneDesk's copy of mail and events current (T8.1–T8.4, ARCHITECTURE §10):
 * - push: Corsair hears from Gmail / Calendar → `WebhooksService.handleCorsairChange`
 *   queues one sync job per person (bursts collapse into one);
 * - the jobs run the same quick syncs as the pages' Refresh, then tell the person's open
 *   tabs (`publish`) and queue embeddings for new items;
 * - reconcile: when the app opens or the live connection comes back, queue both syncs
 *   (at most once a minute), because push is not guaranteed (Corsair docs, Q5).
 */
const DAY_MS = 86_400_000;
import { enqueueJob } from "../utils/jobs";
import { publish } from "../realtime";
import type CalendarService from "../calendar";
import type GmailService from "../gmail";

/** Calendar push re-reads this window around today. */
const CALENDAR_BACK_DAYS = 14;
const CALENDAR_AHEAD_DAYS = 90;
/** Push bursts within this many seconds become one sync. */
export const PUSH_DEBOUNCE_SECONDS = 2;
export const RECONCILE_EVERY_MS = 60_000;

type Gmail = Pick<GmailService, "sync">;
type Calendar = Pick<CalendarService, "sync">;

class SyncService {
  private readonly reconciledAt = new Map<string, number>();

  constructor(
    private readonly gmail: Gmail,
    private readonly calendar: Calendar,
  ) {}

  /** Queues a quick sync for one app (push, reconcile). */
  async queue(userId: string, app: "gmail" | "calendar", delaySeconds = 0): Promise<boolean> {
    const job = app === "gmail" ? "gmail-sync" : "calendar-sync";
    return enqueueJob(
      job,
      { userId },
      {
        singletonKey: `${job}:${userId}`,
        ...(delaySeconds ? { startAfterSeconds: delaySeconds } : {}),
      },
    );
  }

  /** gmail-sync job: fetch what changed in Gmail, then refresh the person's tabs. */
  async runGmail(userId: string, now = new Date()): Promise<{ changed: number }> {
    const out = await this.gmail.sync(userId, now, true);
    if (out.changed > 0) {
      await publish(userId, "mail");
      await enqueueJob("embed-new", { userId }, { singletonKey: `embed-new:${userId}` });
    }
    return { changed: out.changed };
  }

  /** calendar-sync job: re-read two weeks back to three months ahead. */
  async runCalendar(userId: string, now = new Date()): Promise<{ changed: number }> {
    const from = new Date(now.getTime() - CALENDAR_BACK_DAYS * DAY_MS);
    const to = new Date(now.getTime() + CALENDAR_AHEAD_DAYS * DAY_MS);
    const out = await this.calendar.sync(
      userId,
      { from: from.toISOString(), to: to.toISOString() },
      now,
      true,
    );
    if (out.changed > 0) {
      await publish(userId, "calendar");
      await enqueueJob("embed-new", { userId }, { singletonKey: `embed-new:${userId}` });
    }
    return { changed: out.changed };
  }

  /** The app opened or reconnected: catch up on anything push missed (Q5). */
  async reconcile(userId: string, now = new Date()): Promise<{ queued: boolean }> {
    const last = this.reconciledAt.get(userId);
    if (last !== undefined && now.getTime() - last < RECONCILE_EVERY_MS) {
      return { queued: false };
    }
    this.reconciledAt.set(userId, now.getTime());
    if (this.reconciledAt.size > 10_000) this.reconciledAt.clear();
    const [a, b] = await Promise.all([this.queue(userId, "gmail"), this.queue(userId, "calendar")]);
    return { queued: a || b };
  }
}

export default SyncService;
