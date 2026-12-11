import { z } from "zod";

/** PEM values in .env files are often written on one line with literal "\n". */
const pem = z
  .string()
  .transform((value) => value.replace(/\\n/g, "\n").trim())
  .pipe(z.string().startsWith("-----BEGIN PUBLIC KEY-----"));

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  // Web origin: CORS, Clerk authorizedParties and the connect `returnTo` allowlist.
  WEB_URL: z.url(),
  // Future mobile app scheme (e.g. "onedesk") for the `returnTo` allowlist.
  MOBILE_DEEP_LINK_SCHEME: z
    .string()
    .regex(/^[a-z][a-z0-9+.-]*$/, "use a lowercase URL scheme such as 'onedesk'")
    .optional(),

  // Clerk
  CLERK_SECRET_KEY: z.string().startsWith("sk_"),
  CLERK_JWT_KEY: pem,
  CLERK_ISSUER: z.url(),
  CLERK_JWT_AUDIENCE: z.string().min(1).optional(),
  // Svix secret for POST /webhooks/clerk (whsec_…)
  CLERK_WEBHOOK_SIGNING_SECRET: z.string().startsWith("whsec_"),

  // AES-256-GCM for secrets we store (users' AI keys). See utils/crypto.ts.
  ENCRYPTION_KEY: z
    .string()
    .refine(
      (v) => Buffer.from(v, "base64").length === 32,
      "must be 32 random bytes, base64-encoded",
    ),
  ENCRYPTION_KEY_VERSION: z.coerce.number().int().min(1).default(1),
  // "version:base64,…" decrypt-only keys during rotation.
  ENCRYPTION_KEYS_PREVIOUS: z.string().optional(),
});

export type ServicesEnv = z.infer<typeof envSchema>;

export function parseServicesEnv(source: Record<string, string | undefined>): ServicesEnv {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(
      `Invalid environment variables for @repo/services:\n${z.prettifyError(result.error)}\n` +
        "See .env.example and docs/SETUP.md.",
    );
  }
  return result.data;
}

export const env = parseServicesEnv(process.env);
