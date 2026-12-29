/**
 * Test-database helpers (tests only; never imported by app code).
 *
 * Each package's tests use their own database (`onedesk_test_<name>`) so turbo can run
 * packages in parallel. The database is rebuilt for every run: init SQL (roles +
 * extensions) as superuser, then every migration as `app_migrator`.
 *
 * TEST_DATABASE_ADMIN_URL: superuser URL to the `postgres` maintenance database,
 * default postgres://postgres:postgres@localhost:5432/postgres (docker compose).
 */
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";
import { runInitSql } from "./scripts/init-db";

import { DEFAULT_ADMIN_URL, testDatabaseUrls, type TestDatabaseUrls } from "./test-urls.mjs";

export { testDatabaseEnv, testDatabaseUrls, type TestDatabaseUrls } from "./test-urls.mjs";

/** Drops and recreates the test database, then runs init SQL and all migrations. */
/** Plain-language reason the test superuser can't connect (never prints the password). */
function explainConnectError(error: unknown, adminUrl: string): string {
  const url = new URL(adminUrl);
  const where = `${url.username}@${url.hostname}:${url.port || "5432"}`;
  const code = (error as { code?: string } | null)?.code;
  const fix =
    "Set TEST_DATABASE_ADMIN_URL in the root .env to a Postgres superuser (see README.md, Testing).";
  if (code === "28P01") {
    return `Tests can't sign in to Postgres as ${where}: wrong password. If you also have Postgres installed outside Docker, it may be the one answering on that port. ${fix}`;
  }
  if (code === "ECONNREFUSED") {
    return `Tests can't reach Postgres at ${where}: nothing is listening. Start it with "docker compose up -d --wait postgresdb". ${fix}`;
  }
  if (code === "3D000") return `Tests connected as ${where} but its database doesn't exist. ${fix}`;
  return `Tests can't connect to Postgres as ${where} (${code ?? "unknown error"}). ${fix}`;
}

export async function prepareTestDatabase(name: string): Promise<TestDatabaseUrls> {
  if (!/^onedesk_test_[a-z0-9_]+$/.test(name)) {
    throw new Error(`Refusing to recreate "${name}": test databases must be named onedesk_test_*`);
  }
  const adminUrl = process.env.TEST_DATABASE_ADMIN_URL ?? DEFAULT_ADMIN_URL;
  const maintenance = new Client({ connectionString: adminUrl });
  try {
    await maintenance.connect();
  } catch (error) {
    throw new Error(explainConnectError(error, adminUrl), { cause: error });
  }
  try {
    await maintenance.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await maintenance.query(`CREATE DATABASE ${name}`);
  } finally {
    await maintenance.end();
  }

  const urls = testDatabaseUrls(name, adminUrl);
  // Test databases are local and use the development passwords, whatever .env says.
  await runInitSql(urls.admin, {});

  const pool = new Pool({ connectionString: urls.migrator, max: 1 });
  try {
    await migrate(drizzle({ client: pool }), {
      migrationsFolder: path.join(__dirname, "drizzle"),
    });
  } finally {
    await pool.end();
  }
  return urls;
}

/** Empties every user/app table (as the superuser). Keeps seeded quotes. */
export async function truncateAppTables(adminUrl: string): Promise<void> {
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query(
      `TRUNCATE users, user_settings, history_log, webhook_events,
                corsair_permissions, corsair_events, corsair_entities, corsair_accounts,
                corsair_integrations, rate_limit_hits
       RESTART IDENTITY CASCADE`,
    );
  } finally {
    await client.end();
  }
}
