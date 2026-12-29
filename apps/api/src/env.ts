import { z } from "zod";

const booleanString = z
  .enum(["true", "false", "1", "0"])
  .transform((value) => value === "true" || value === "1");

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(8000),
    // Public API base, used in the OpenAPI document.
    BASE_URL: z.url().default("http://localhost:8000"),
    // The only browser origin allowed by CORS.
    WEB_URL: z.url(),
    // Scalar `/docs` + `/openapi.json`; default on in development, off in production.
    SCALAR_DOCS_ENABLED: booleanString.optional(),
    // Express `trust proxy`: hop count behind load balancers (0 = direct).
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
    // Background jobs (pg-boss) in this process. Turn off on extra API instances that
    // shouldn't run workers. Default on.
    JOBS_ENABLED: booleanString.default(true),
  })
  .transform((env) => ({
    ...env,
    SCALAR_DOCS_ENABLED: env.SCALAR_DOCS_ENABLED ?? env.NODE_ENV !== "production",
  }));

export type ApiEnv = z.infer<typeof envSchema>;

/**
 * Drops empty values, so `KEY=` (as in .env.example) means "not set" rather than
 * "set to an invalid empty string".
 */
function withoutEmpty(source: Record<string, string | undefined>) {
  return Object.fromEntries(Object.entries(source).filter(([, value]) => value?.trim()));
}

export function parseApiEnv(source: Record<string, string | undefined>): ApiEnv {
  const result = envSchema.safeParse(withoutEmpty(source));
  if (!result.success) {
    throw new Error(
      `Invalid environment variables for @repo/api:\n${z.prettifyError(result.error)}\n` +
        "See .env.example and README.md (Configuration).",
    );
  }
  return result.data;
}

export const env = parseApiEnv(process.env);
