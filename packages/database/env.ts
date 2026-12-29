import { z } from "zod";

const postgresUrl = z
  .string()
  .regex(/^postgres(ql)?:\/\//, "must be a postgres:// connection string");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // Runtime role `app_user` (row-level security applies).
  DATABASE_URL: postgresUrl,
  // `app_system` (BYPASSRLS): webhooks and jobs before a tenant is known, account deletion.
  DATABASE_SYSTEM_URL: postgresUrl,
  // `app_corsair`: Corsair's own pool (corsair_* tables only). Needed from Phase 2.
  CORSAIR_DATABASE_URL: postgresUrl.optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DB_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30_000),
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(100).default(15_000),
  DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(100).default(5_000),
});

export type DatabaseEnv = z.infer<typeof envSchema>;

/**
 * Drops empty values, so `KEY=` (as in .env.example) means "not set" rather than
 * "set to an invalid empty string".
 */
function withoutEmpty(source: Record<string, string | undefined>) {
  return Object.fromEntries(Object.entries(source).filter(([, value]) => value?.trim()));
}

export function parseDatabaseEnv(source: Record<string, string | undefined>): DatabaseEnv {
  const result = envSchema.safeParse(withoutEmpty(source));
  if (!result.success) {
    throw new Error(
      `Invalid environment variables for @repo/database:\n${z.prettifyError(result.error)}\n` +
        "See .env.example and README.md (Configuration).",
    );
  }
  return result.data;
}

export const env = parseDatabaseEnv(process.env);
