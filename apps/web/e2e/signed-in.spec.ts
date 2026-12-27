/* eslint-disable turbo/no-undeclared-env-vars -- E2E settings are read by Playwright, not by a turbo task. */
import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yIssues, expectNoSideScroll, SIGNED_IN } from "./helpers";

/**
 * Critical signed-in flows (T9.7) with a real Clerk test user and the API running.
 * Nothing here sends mail, changes Google data or pays: it reads, opens and closes.
 * Skipped unless E2E_CLERK_USER_EMAIL and E2E_CLERK_USER_PASSWORD are set.
 */
test.skip(!SIGNED_IN, "Set E2E_CLERK_USER_EMAIL and E2E_CLERK_USER_PASSWORD to run these.");

async function signIn(page: Page) {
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
  await page.goto("/app");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    /Good (morning|afternoon|evening)/,
  );
}

const PAGES = [
  ["/app", /Good (morning|afternoon|evening)/],
  ["/app/inbox", /Inbox/],
  ["/app/calendar", /Calendar|December|January/],
  ["/app/ai", /Ask in plain words|Assistant/],
  ["/app/search", /Search/],
  ["/app/history", /History/],
  ["/app/requests", /Requests|Suggest/],
  ["/app/integrations", /Connected apps|Integrations/],
  ["/app/settings", /Settings/],
  ["/app/settings/billing", /Plan and billing/],
] as const;

test.describe("signed in", () => {
  test("sign in lands on the dashboard; sign out returns home", async ({ page }) => {
    await signIn(page);
    await clerk.signOut({ page });
    await page.goto("/app");
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("every main page opens, passes axe (with contrast) and fits a phone", async ({ page }) => {
    await signIn(page);
    for (const [path, heading] of PAGES) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toContainText(heading);
      await expectNoSeriousA11yIssues(page);
    }
    await page.setViewportSize({ width: 360, height: 780 });
    for (const [path] of PAGES) {
      await page.goto(path);
      await page.getByRole("heading", { level: 1 }).first().waitFor();
      await expectNoSideScroll(page);
    }
  });

  test("keyboard: ⌘K palette, ? shortcuts, g i goes to the inbox", async ({ page }) => {
    await signIn(page);
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Shift+?");
    await expect(page.getByRole("dialog", { name: /shortcuts/i })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("g");
    await page.keyboard.press("i");
    await expect(page).toHaveURL(/\/app\/inbox/);
  });

  test("NFR-1: the inbox draws in under 300 ms from a warm cache", async ({ page }) => {
    await signIn(page);
    await page.goto("/app/inbox");
    const firstThread = page.locator('main a[href^="/app/inbox/"]').first();
    await firstThread.waitFor();
    await page
      .getByRole("link", { name: /Home|Dashboard/ })
      .first()
      .click();
    await expect(page.getByRole("heading", { level: 1 }).first()).toContainText(/Good/);
    const started = await page.evaluate(() => performance.now());
    await page.keyboard.press("g");
    await page.keyboard.press("i");
    await firstThread.waitFor();
    const took = (await page.evaluate(() => performance.now())) - started;
    test
      .info()
      .annotations.push({ type: "inbox warm paint", description: `${Math.round(took)} ms` });
    expect(took).toBeLessThan(300);
  });

  test("search: words go to the address and results or a note appear", async ({ page }) => {
    await signIn(page);
    await page.goto("/app/search");
    await page.getByRole("searchbox", { name: "Search mail and events" }).fill("invoice");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/q=invoice/);
    await expect(page.getByRole("region", { name: "Results" })).toBeVisible();
  });

  test("assistant: a question gets a reply (needs an AI key or Pro)", async ({ page }) => {
    test.skip(!process.env.E2E_ASSISTANT, "Set E2E_ASSISTANT=1 to spend one assistant reply.");
    await signIn(page);
    await page.goto("/app/ai");
    await page.getByLabel("Message the assistant").fill("What's on my calendar tomorrow?");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("log", { name: "Conversation" })).toContainText(/./, {
      timeout: 60_000,
    });
  });
});
