/**
 * Test env values for Vitest configs. No imports on purpose: configs load this file
 * with Node's own resolver, which cannot follow extensionless relative imports.
 */
export const TEST_CLERK_ISSUER = "https://clerk.onedesk.test";
export const TEST_WEB_URL = "http://localhost:3000";

/** Env every test runner that loads @repo/services needs (besides the database URLs). */
export const testServicesEnv = {
  WEB_URL: TEST_WEB_URL,
  CLERK_SECRET_KEY: "sk_test_onedesk_unit_tests",
  CLERK_ISSUER: TEST_CLERK_ISSUER,
  // Tests never use the AI settings or keys in your own .env: the app's AI is off
  // (empty means "not set") and the provider is the default. Tests that need it pass
  // their own fake.
  AI_APP_PROVIDER: "gemini",
  AI_MODEL_DEFAULT: "",
  GEMINI_API_KEY: "",
  OPENAI_API_KEY: "",
} as const;
