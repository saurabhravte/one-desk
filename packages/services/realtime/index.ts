/**
 * Live updates (T8.3, D12): services `publish(userId, topic)` when something changed;
 * the browser's subscription hears it and refetches. Messages carry only who and which
 * kind of thing changed, never content (SECURITY §8b), so they can travel through
 * Postgres NOTIFY to every API instance.
 */
import { EventEmitter } from "node:events";
import { listen, sql, systemDb } from "@repo/database";
import { logger } from "@repo/logger";

export const REALTIME_TOPICS = ["mail", "calendar", "ai", "billing", "history", "apps"] as const;
export type RealtimeTopic = (typeof REALTIME_TOPICS)[number];

export interface RealtimeHub {
  publish(userId: string, topic: RealtimeTopic): Promise<void>;
  /** Calls `listener` for this person's changes until the returned function is called. */
  subscribe(userId: string, listener: (topic: RealtimeTopic) => void): () => void;
}

const CHANNEL = "onedesk_realtime";

class LocalFanOut {
  private readonly emitter = new EventEmitter().setMaxListeners(0);
  deliver(userId: string, topic: RealtimeTopic) {
    this.emitter.emit(userId, topic);
  }
  subscribe(userId: string, listener: (topic: RealtimeTopic) => void) {
    this.emitter.on(userId, listener);
    return () => void this.emitter.off(userId, listener);
  }
}

/** One process (tests, scripts): delivers straight to local subscribers. */
export class MemoryHub implements RealtimeHub {
  private readonly local = new LocalFanOut();
  async publish(userId: string, topic: RealtimeTopic) {
    this.local.deliver(userId, topic);
  }
  subscribe(userId: string, listener: (topic: RealtimeTopic) => void) {
    return this.local.subscribe(userId, listener);
  }
}

function parse(payload: string): { userId: string; topic: RealtimeTopic } | null {
  try {
    const m = JSON.parse(payload) as { u?: unknown; t?: unknown };
    if (typeof m.u !== "string" || !/^[0-9a-f-]{36}$/i.test(m.u)) return null;
    if (!REALTIME_TOPICS.includes(m.t as RealtimeTopic)) return null;
    return { userId: m.u, topic: m.t as RealtimeTopic };
  } catch {
    return null;
  }
}

/** API servers: NOTIFY reaches every instance's LISTEN, which delivers locally. */
export class PostgresHub implements RealtimeHub {
  private readonly local = new LocalFanOut();
  private readonly listener = listen(CHANNEL, (payload) => {
    const m = parse(payload);
    if (m) this.local.deliver(m.userId, m.topic);
  });
  async publish(userId: string, topic: RealtimeTopic) {
    await systemDb.execute(
      sql`SELECT pg_notify(${CHANNEL}, ${JSON.stringify({ u: userId, t: topic })})`,
    );
  }
  subscribe(userId: string, listener: (topic: RealtimeTopic) => void) {
    return this.local.subscribe(userId, listener);
  }
  close() {
    return this.listener.close();
  }
}

let hub: RealtimeHub = new MemoryHub();

export function getRealtime(): RealtimeHub {
  return hub;
}

/** apps/api installs the Postgres hub at start-up; tests may install their own. */
export function setRealtime(next: RealtimeHub): void {
  hub = next;
}

/** Tells the person's open tabs that something changed. Never throws. */
export async function publish(userId: string, topic: RealtimeTopic): Promise<void> {
  try {
    await hub.publish(userId, topic);
  } catch (error) {
    logger.warn("Could not publish a live update", {
      topic,
      error: (error as Error).name,
    });
  }
}
