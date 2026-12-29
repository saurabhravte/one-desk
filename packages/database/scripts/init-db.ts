/**
 * Runs packages/database/init/*.sql (roles + extensions) as a superuser or, on hosted
 * Postgres such as Neon, as the database owner. Docker does this automatically on first
 * start; use this for CI, tests, a Postgres you installed yourself, or production:
 *   pnpm --filter @repo/database db:init
 *
 * DATABASE_ADMIN_URL: superuser (or owner) connection to the target database.
 *
 * Passwords: the SQL creates the roles with development passwords (app_user_dev, …).
 * For any database that isn't on this computer, set all four of
 *   APP_MIGRATOR_PASSWORD, APP_USER_PASSWORD, APP_SYSTEM_PASSWORD, APP_CORSAIR_PASSWORD
 * (random, 24+ characters). They replace the development ones, also on roles that
 * already exist. They are sent only to the database and never printed.
 */
import "dotenv/config";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";

export const ROLE_PASSWORD_VARS = {
  app_migrator: "APP_MIGRATOR_PASSWORD",
  app_user: "APP_USER_PASSWORD",
  app_system: "APP_SYSTEM_PASSWORD",
  app_corsair: "APP_CORSAIR_PASSWORD",
} as const;

type Role = keyof typeof ROLE_PASSWORD_VARS;
export type RolePasswords = Record<Role, string>;

const ROLES = Object.keys(ROLE_PASSWORD_VARS) as Role[];
const MIN_PASSWORD_LENGTH = 24;

/** True for a database on this computer (docker, tests), where development passwords are fine. */
export function isLocalDatabase(url: string): boolean {
  const host = new URL(url).hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
}

/**
 * The production passwords from the environment: all four, or null when none is set.
 * Throws on a partial set or a short password, naming the variable but never the value.
 */
export function rolePasswordsFrom(
  source: Record<string, string | undefined>,
): RolePasswords | null {
  const values = ROLES.map((role) => [role, source[ROLE_PASSWORD_VARS[role]]?.trim()] as const);
  const set = values.filter(([, value]) => value);
  if (set.length === 0) return null;
  const missing = values.filter(([, value]) => !value).map(([role]) => ROLE_PASSWORD_VARS[role]);
  if (missing.length) {
    throw new Error(`Set all four role passwords, or none. Missing: ${missing.join(", ")}.`);
  }
  for (const [role, value] of values) {
    if ((value ?? "").length < MIN_PASSWORD_LENGTH) {
      throw new Error(
        `${ROLE_PASSWORD_VARS[role]} is too short: use at least ${MIN_PASSWORD_LENGTH} random characters.`,
      );
    }
  }
  return Object.fromEntries(values) as RolePasswords;
}

/** A SQL string literal, so a password with quotes or backslashes stays one value. */
function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/** Swaps each role's development password in the init SQL for its production one. */
export function withRolePasswords(sql: string, passwords: RolePasswords): string {
  let out = sql;
  for (const role of ROLES) {
    const dev = `PASSWORD '${role}_dev'`;
    if (!out.includes(dev)) throw new Error(`init SQL no longer creates ${role} as expected`);
    out = out.split(dev).join(`PASSWORD ${sqlLiteral(passwords[role])}`);
  }
  return out;
}

export async function runInitSql(
  adminUrl: string,
  source: Record<string, string | undefined> = process.env,
): Promise<void> {
  const passwords = rolePasswordsFrom(source);
  if (!passwords && !isLocalDatabase(adminUrl)) {
    throw new Error(
      "This database isn't on this computer, so the development role passwords can't be used. " +
        `Set ${Object.values(ROLE_PASSWORD_VARS).join(", ")} first (see README, Deployment).`,
    );
  }
  const dir = path.join(__dirname, "..", "init");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  try {
    for (const file of files) {
      const sql = await readFile(path.join(dir, file), "utf8");
      await client.query(passwords ? withRolePasswords(sql, passwords) : sql);
    }
    if (passwords) {
      // Roles made earlier (a second run, or created by hand) get the new passwords too.
      for (const role of ROLES) {
        await client.query(`ALTER ROLE ${role} PASSWORD ${sqlLiteral(passwords[role])}`);
      }
    }
  } finally {
    await client.end();
  }
}

async function main() {
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  if (!adminUrl) {
    throw new Error(
      "DATABASE_ADMIN_URL is not set (superuser or owner postgres:// URL to the target database).",
    );
  }
  await runInitSql(adminUrl);
  console.log("Database roles and extensions are ready.");
}

if (require.main === module) {
  main().catch((error: unknown) => {
    // Our own messages name variables, never values; a database error may quote SQL, so
    // only its first line is shown.
    const message = error instanceof Error ? error.message : String(error);
    console.error(message.split("\n")[0]);
    process.exit(1);
  });
}
