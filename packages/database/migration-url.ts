/**
 * drizzle-kit (migrations) connects as `app_migrator`. Kept apart from env.ts so
 * migration tooling doesn't need the runtime variables.
 */
export function migrationUrl(source: Record<string, string | undefined> = process.env): string {
  const url = source.DATABASE_MIGRATION_URL;
  if (!url || !/^postgres(ql)?:\/\//.test(url)) {
    throw new Error(
      "DATABASE_MIGRATION_URL is missing or invalid (postgres:// URL for the app_migrator role).",
    );
  }
  return url;
}
