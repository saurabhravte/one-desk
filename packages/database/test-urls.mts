/**
 * Test database URLs (tests only). Side-effect free so vitest configs can import it.
 * Role passwords match init/01-roles-and-extensions.sql (development only).
 */
export const DEFAULT_ADMIN_URL = "postgres://postgres:postgres@localhost:5432/postgres";

export type TestDatabaseUrls = {
  admin: string;
  migrator: string;
  user: string;
  system: string;
  corsair: string;
};

/** Role passwords match init/01-roles-and-extensions.sql (development only). */
export function testDatabaseUrls(
  name: string,
  adminUrl = process.env.TEST_DATABASE_ADMIN_URL ?? DEFAULT_ADMIN_URL,
): TestDatabaseUrls {
  const base = new URL(adminUrl);
  const forRole = (user: string, password: string) => {
    const url = new URL(base.toString());
    url.username = user;
    url.password = password;
    url.pathname = `/${name}`;
    return url.toString();
  };
  const admin = new URL(base.toString());
  admin.pathname = `/${name}`;
  return {
    admin: admin.toString(),
    migrator: forRole("app_migrator", "app_migrator_dev"),
    user: forRole("app_user", "app_user_dev"),
    system: forRole("app_system", "app_system_dev"),
    corsair: forRole("app_corsair", "app_corsair_dev"),
  };
}

/** Env values for a vitest config so `@repo/database` connects to the test database. */
export function testDatabaseEnv(name: string): Record<string, string> {
  const urls = testDatabaseUrls(name);
  return {
    DATABASE_URL: urls.user,
    DATABASE_SYSTEM_URL: urls.system,
    CORSAIR_DATABASE_URL: urls.corsair,
    DATABASE_MIGRATION_URL: urls.migrator,
    DB_POOL_MAX: "4",
  };
}
