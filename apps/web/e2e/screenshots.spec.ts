/* eslint-disable turbo/no-undeclared-env-vars -- E2E settings are read by Playwright, not by a turbo task. */
import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { test } from "@playwright/test";
import { scrollThrough, SIGNED_IN } from "./helpers";

/**
 * Real screenshots of the product, light and dark (T9.3), for the README and store
 * listings: `pnpm e2e:screenshots`. Uses your test user's real data, so look at the
 * images before sharing them. Written to apps/web/test-results/screenshots/ (git-ignored).
 */
test.skip(!SIGNED_IN, "Set E2E_CLERK_USER_EMAIL and E2E_CLERK_USER_PASSWORD to capture.");

const SHOTS = [
  ["dashboard", "/app"],
  ["inbox", "/app/inbox"],
  ["calendar", "/app/calendar"],
  ["assistant", "/app/ai"],
  ["search", "/app/search"],
  ["history", "/app/history"],
  ["apps", "/app/apps"],
  ["settings", "/app/settings"],
] as const;

for (const scheme of ["light", "dark"] as const) {
  test(`@screenshots ${scheme}`, async ({ browser }) => {
    const context = await browser.newContext({
      colorScheme: scheme,
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    await setupClerkTestingToken({ page });
    await page.goto("/sign-in");
    await clerk.signIn({
      page,
      signInParams: {
        strategy: "password",
        identifier: process.env.E2E_CLERK_USER_EMAIL!,
        password: process.env.E2E_CLERK_USER_PASSWORD!,
      },
    });
    for (const [name, path] of SHOTS) {
      await page.goto(path);
      await page.getByRole("heading", { level: 1 }).first().waitFor();
      await page.waitForTimeout(800);
      await page.screenshot({ path: `test-results/screenshots/${name}-${scheme}.png` });
    }
    for (const [name, path] of [
      ["home", "/"],
      ["how-it-works", "/how-it-works"],
    ] as const) {
      await page.goto(path);
      await scrollThrough(page);
      await page.screenshot({
        path: `test-results/screenshots/${name}-${scheme}.png`,
        fullPage: true,
      });
    }
    await context.close();
  });
}
