import "dotenv/config";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";
import { logger } from "@repo/logger";
import { env } from "./env";
import * as schema from "./schema";

export type DatabaseRole = "user" | "system" | "corsair";

function poolConfig(connectionString: string, role: DatabaseRole): PoolConfig {
  return {
    connectionString,
    max: env.DB_POOL_MAX,
    idleTimeoutMillis: env.DB_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: env.DB_CONNECTION_TIMEOUT_MS,
    statement_timeout: env.DB_STATEMENT_TIMEOUT_MS,
    application_name: `onedesk-${role}`,
  };
}

function createPool(connectionString: string, role: DatabaseRole): Pool {
  const pool = new Pool(poolConfig(connectionString, role));
  // An idle client can error (e.g. the server restarts); log it instead of crashing.
  pool.on("error", (error) => {
    logger.error("Idle database client error", { role, code: (error as { code?: string }).code });
  });
  return pool;
}

/** Runtime pool (`app_user`, row-level security). Use through `withUserTx`. */
export const userPool = createPool(env.DATABASE_URL, "user");
/** `app_system` (BYPASSRLS): webhooks, jobs, tenant resolution, account deletion only. */
export const systemPool = createPool(env.DATABASE_SYSTEM_URL, "system");

let corsairPool: Pool | undefined;
/** `app_corsair` pool for Corsair (created on first use; needs CORSAIR_DATABASE_URL). */
export function getCorsairPool(): Pool {
  if (!corsairPool) {
    if (!env.CORSAIR_DATABASE_URL) {
      throw new Error(
        "CORSAIR_DATABASE_URL is not set (postgres:// URL for the app_corsair role).",
      );
    }
    corsairPool = createPool(env.CORSAIR_DATABASE_URL, "corsair");
  }
  return corsairPool;
}

export type Database = NodePgDatabase<typeof schema>;
/** A transaction handle (the argument of `db.transaction(async (tx) => …)`). */
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** Either the database or a transaction: services accept both where useful. */
export type DbOrTx = Database | Tx;

export const db: Database = drizzle({ client: userPool, schema });
export const systemDb: Database = drizzle({ client: systemPool, schema });

let closing: Promise<void> | undefined;
/** Drains and closes every pool. Safe to call more than once (SIGTERM + SIGINT). */
export function closeDatabase(): Promise<void> {
  closing ??= Promise.all([userPool.end(), systemPool.end(), corsairPool?.end()]).then(
    () => undefined,
  );
  return closing;
}

export { schema };
export * from "drizzle-orm";
export default db;
