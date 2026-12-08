import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOGGER_LEVEL: z.enum(["error", "warn", "info", "debug"]).optional(),
});

export type LoggerEnv = z.infer<typeof envSchema>;

export function parseLoggerEnv(source: Record<string, string | undefined>): LoggerEnv {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(
      `Invalid environment variables for @repo/logger:\n${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}

export const env = parseLoggerEnv(process.env);
