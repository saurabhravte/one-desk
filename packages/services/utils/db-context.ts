/**
 * Every user request does its database work through `withUserTx` (RULES §5):
 * one transaction, as `app_user`, with `app.current_user_id` set transaction-locally,
 * so row-level security limits every query to that user. Pooled connections can't
 * leak the setting because it ends with the transaction.
 *
 * `withSystemTx` (app_system, BYPASSRLS) is ONLY for webhooks and jobs before a tenant
 * is known, tenant resolution from a verified token, and account deletion.
 */
import { db, sql, systemDb, type Tx } from "@repo/database";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function withUserTx<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!UUID.test(userId)) {
    throw new Error("withUserTx needs the internal user id (uuid) from the request context");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.current_user_id', ${userId}, true)`);
    return fn(tx);
  });
}

export async function withSystemTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return systemDb.transaction(fn);
}
