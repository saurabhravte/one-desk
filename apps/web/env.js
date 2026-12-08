import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

/**
 * Web env, validated at build and start (skip with SKIP_ENV_VALIDATION for CI builds).
 * Only NEXT_PUBLIC_* values reach the browser; Clerk's SDK reads the Clerk values
 * from process.env itself, this file makes sure they are there and well formed.
 */
export const env = createEnv({
  server: {
    CLERK_SECRET_KEY: z.string().startsWith("sk_"),
  },

  client: {
    // Express API base for tRPC, e.g. http://localhost:8000/trpc
    NEXT_PUBLIC_API_URL: z.url().optional(),
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: z.string().startsWith("pk_"),
    NEXT_PUBLIC_CLERK_SIGN_IN_URL: z.string().startsWith("/").default("/sign-in"),
    NEXT_PUBLIC_CLERK_SIGN_UP_URL: z.string().startsWith("/").default("/sign-up"),
  },

  // Next.js inlines NEXT_PUBLIC_* only when written out in full.
  runtimeEnv: {
    CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY,
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    NEXT_PUBLIC_CLERK_SIGN_IN_URL: process.env.NEXT_PUBLIC_CLERK_SIGN_IN_URL,
    NEXT_PUBLIC_CLERK_SIGN_UP_URL: process.env.NEXT_PUBLIC_CLERK_SIGN_UP_URL,
  },
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
  emptyStringAsUndefined: true,
});
