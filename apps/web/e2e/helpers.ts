/* eslint-disable turbo/no-undeclared-env-vars -- E2E settings are read by Playwright, not by a turbo task. */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** axe with colour contrast (real layout here): no serious or critical issues. */
export async function expectNoSeriousA11yIssues(page: Page) {
  const result = await new AxeBuilder({ page }).analyze();
  const serious = result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`);
  expect(serious).toEqual([]);
}

/** Nothing wider than the window (DESIGN: 360 px and up). */
export async function expectNoSideScroll(page: Page) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(extra).toBeLessThanOrEqual(0);
}

/** Scroll down the page so scroll-revealed sections draw. */
export async function scrollThrough(page: Page) {
  const height = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < height; y += 500) {
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(400);
}

export const SIGNED_IN = Boolean(
  process.env.E2E_CLERK_USER_EMAIL && process.env.E2E_CLERK_USER_PASSWORD,
);
