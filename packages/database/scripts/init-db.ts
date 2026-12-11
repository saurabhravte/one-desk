/**
 * Runs packages/database/init/*.sql (roles + extensions) as a superuser.
 * Docker does this automatically on first start; use this for CI, tests or a
 * Postgres you installed yourself:  pnpm --filter @repo/database db:init
 *
 * DATABASE_ADMIN_URL: superuser connection to the target database.
 */
import "dotenv/config";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";

export async function runInitSql(adminUrl: string): Promise<void> {
  const dir = path.join(__dirname, "..", "init");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    for (const file of files) {
      await client.query(await readFile(path.join(dir, file), "utf8"));
    }
  } finally {
    await client.end();
  }
}

async function main() {
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  if (!adminUrl) {
    throw new Error(
      "DATABASE_ADMIN_URL is not set (superuser postgres:// URL to the target database).",
    );
  }
  await runInitSql(adminUrl);
  console.log("Database roles and extensions are ready.");
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
