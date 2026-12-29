import { z } from "zod";

/** PEM values in .env files are often written on one line with literal "\n". */
const pem = z
  .string()
  .transform((value) => value.replace(/\\n/g, "\n").trim())
  .pipe(z.string().startsWith("-----BEGIN PUBLIC KEY-----"));

const envSchema = z
  .object({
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

    // Corsair (Phase 2). All three or none: without them the app runs and the
    // Connect apps page says connecting isn't set up yet.
    // Key-encryption key for Corsair's stored credentials: `openssl rand -base64 32`.
    CORSAIR_KEK: z
      .string()
      .refine(
        (v) => Buffer.from(v, "base64").length >= 32,
        "must be at least 32 random bytes, base64-encoded",
      )
      .optional(),
    // Hub project key: ck_dev_… locally, ck_prod_… in production.
    CORSAIR_API_KEY: z
      .string()
      .regex(/^ck_(dev|prod)_[A-Za-z0-9_-]+$/, "must start with ck_dev_ or ck_prod_")
      .optional(),
    CORSAIR_SIGNING_SECRET: z.string().min(16).optional(),
    // managed = Corsair's Google app (development); byo = ours (needs Google verification). Q22.
    CORSAIR_OAUTH_MODE: z.enum(["managed", "byo"]).default("managed"),
    // Only to point at a non-default Hub.
    CORSAIR_HUB_API_URL: z.url().optional(),
    // Development (ck_dev_) only: where the Hub delivers, read by Corsair itself.
    // Our API is on :8000 and the Hub cannot reach localhost, so use the ngrok URL:
    // https://<id>.ngrok-free.app/api/corsair. Production registers it in the Hub dashboard.
    CORSAIR_DELIVERY_URL: z
      .url()
      .refine(
        (v) => new URL(v).pathname.replace(/\/$/, "") === "/api/corsair",
        "must end in /api/corsair",
      )
      .optional(),

    // AI (Phase 5, D120). The app's own key, used only for Pro people without their own
    // key (D21); without it, AI needs people's own keys. Gemini by default, and only a
    // cheap model (D92): gemini-3.5-flash-lite unless AI_MODEL_DEFAULT says otherwise.
    AI_APP_PROVIDER: z.enum(["gemini", "openai"]).default("gemini"),
    GEMINI_API_KEY: z.string().min(20).optional(),
    OPENAI_API_KEY: z.string().startsWith("sk-").min(20).optional(),
    AI_MODEL_DEFAULT: z.string().min(1).max(100).optional(),
    // Questions the assistant may ask before it has to act (D18: default 2, at most 3).
    AI_MAX_FOLLOWUPS: z.coerce.number().int().min(0).max(3).default(2),

    // Billing (Phase 7, D22). All four or none; without them the billing page says
    // upgrading isn't set up. Test keys (rzp_test_) in development.
    RAZORPAY_KEY_ID: z
      .string()
      .regex(/^rzp_(test|live)_[A-Za-z0-9]+$/)
      .optional(),
    RAZORPAY_KEY_SECRET: z.string().min(10).optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().min(8).optional(),
    RAZORPAY_PRO_PLAN_ID: z
      .string()
      .regex(/^plan_[A-Za-z0-9]+$/)
      .optional(),
  })
  .superRefine((e, ctx) => {
    const set = [e.CORSAIR_KEK, e.CORSAIR_API_KEY, e.CORSAIR_SIGNING_SECRET].filter(Boolean).length;
    if (set !== 0 && set !== 3) {
      ctx.addIssue({
        code: "custom",
        path: ["CORSAIR_KEK"],
        message:
          "set CORSAIR_KEK, CORSAIR_API_KEY and CORSAIR_SIGNING_SECRET together, or none of them",
      });
    }
    const billing = [
      e.RAZORPAY_KEY_ID,
      e.RAZORPAY_KEY_SECRET,
      e.RAZORPAY_WEBHOOK_SECRET,
      e.RAZORPAY_PRO_PLAN_ID,
    ].filter(Boolean).length;
    if (billing !== 0 && billing !== 4) {
      ctx.addIssue({
        code: "custom",
        path: ["RAZORPAY_KEY_ID"],
        message:
          "set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET and RAZORPAY_PRO_PLAN_ID together, or none of them",
      });
    }
    if (e.NODE_ENV === "production" && e.RAZORPAY_KEY_ID?.startsWith("rzp_test_")) {
      ctx.addIssue({
        code: "custom",
        path: ["RAZORPAY_KEY_ID"],
        message: "production needs a live Razorpay key (rzp_live_…)",
      });
    }
    // A model from one provider sent to the other fails on every call, so stop at start.
    const model = e.AI_MODEL_DEFAULT;
    if (model && (e.AI_APP_PROVIDER === "gemini") !== model.startsWith("gemini-")) {
      ctx.addIssue({
        code: "custom",
        path: ["AI_MODEL_DEFAULT"],
        message: `"${model}" isn't ${e.AI_APP_PROVIDER === "gemini" ? "a Gemini" : "an OpenAI"} model: change it or remove the line to use the default`,
      });
    }
    if (e.CORSAIR_KEK && e.CORSAIR_KEK === e.ENCRYPTION_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["CORSAIR_KEK"],
        message: "must differ from ENCRYPTION_KEY",
      });
    }
    if (e.NODE_ENV === "production" && e.CORSAIR_API_KEY?.startsWith("ck_dev_")) {
      ctx.addIssue({
        code: "custom",
        path: ["CORSAIR_API_KEY"],
        message: "use a ck_prod_ key in production",
      });
    }
  });

export type ServicesEnv = z.infer<typeof envSchema>;

/**
 * Drops empty values, so `KEY=` (as in .env.example) means "not set" rather than
 * "set to an invalid empty string".
 */
function withoutEmpty(source: Record<string, string | undefined>) {
  return Object.fromEntries(Object.entries(source).filter(([, value]) => value?.trim()));
}

export function parseServicesEnv(source: Record<string, string | undefined>): ServicesEnv {
  const result = envSchema.safeParse(withoutEmpty(source));
  if (!result.success) {
    throw new Error(
      `Invalid environment variables for @repo/services:\n${z.prettifyError(result.error)}\n` +
        "See .env.example and README.md (Configuration).",
    );
  }
  return result.data;
}

export const env = parseServicesEnv(process.env);
