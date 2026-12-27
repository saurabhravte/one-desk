/* eslint-disable turbo/no-undeclared-env-vars -- E2E settings are read by Playwright, not by a turbo task. */
import { clerkSetup } from "@clerk/testing/playwright";

/**
 * Signed-in tests use Clerk's testing token (no bot check). It needs the real Clerk
 * keys, so it runs only when a test user is configured.
 */
export default async function globalSetup() {
  if (process.env.E2E_CLERK_USER_EMAIL && process.env.E2E_CLERK_USER_PASSWORD) {
    await clerkSetup();
  }
}
