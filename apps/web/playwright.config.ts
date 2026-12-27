/* eslint-disable turbo/no-undeclared-env-vars -- E2E settings are read by Playwright, not by a turbo task. */
import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests (T9.7) against a production build: `pnpm --filter web build` first,
 * then `pnpm e2e` from the repo root (it starts `next start` on port 3100 unless
 * something already listens there). Signed-in tests need a Clerk test user
 * (E2E_CLERK_USER_EMAIL / E2E_CLERK_USER_PASSWORD) and the API running; without them
 * they are skipped. Browsers: `pnpm --filter web exec playwright install chromium`
 * once, or point E2E_CHROME_PATH at an installed Chrome.
 */
const PORT = Number(process.env.E2E_PORT ?? 3100);
const chromePath = process.env.E2E_CHROME_PATH;

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    ...(chromePath ? { launchOptions: { executablePath: chromePath } } : {}),
  },
  webServer: {
    command: `next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
