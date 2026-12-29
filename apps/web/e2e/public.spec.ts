import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yIssues, expectNoSideScroll, scrollThrough } from "./helpers";

/** The public pages (T9.1, T9.2) in a real browser: content, keyboard, a11y, sizes. */

test.describe("public pages", () => {
  test("home: headline, demo controls, and the way in", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "All your work, one calm desk.",
    );
    const demo = page.getByRole("region", { name: "Product demo" });
    await demo.getByRole("button", { name: "Pause the demo" }).click();
    await expect(demo.getByRole("button", { name: "Play the demo" })).toBeVisible();
    await demo.getByRole("button", { name: "Next step" }).click();
    await expect(demo).toContainText("2 of 3");
    await page.getByRole("banner").getByRole("link", { name: "Get started" }).click();
    await expect(page).toHaveURL(/\/sign-up/);
  });

  test("keyboard: the first Tab offers Skip to content, then the navigation", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main$/);
    await page.goto("/");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "OneDesk" })).toBeFocused();
  });

  test("how it works: five steps, the data flow, three demo charts", async ({ page }) => {
    await page.goto("/how-it-works");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("How OneDesk works");
    await expect(page.getByRole("heading", { level: 3, name: /Step \d/ })).toHaveCount(5);
    await expect(
      page.getByRole("img", { name: "How your data moves through OneDesk" }),
    ).toBeVisible();
    await scrollThrough(page);
    await expect(page.getByText("Illustrative demo data", { exact: true })).toHaveCount(3);
  });

  test("theme: dark is applied and remembered", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("radio", { name: "Dark" }).first().click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/);
  });

  test("reduced motion: still frames, no autoplay", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("/");
    const demo = page.getByRole("region", { name: "Product demo" });
    await expect(demo.getByRole("button", { name: /Pause|Play/ })).toHaveCount(0);
    await page.waitForTimeout(5_000);
    await expect(demo).toContainText("1 of 3");
    await context.close();
  });

  for (const scheme of ["light", "dark"] as const) {
    for (const path of ["/", "/how-it-works"]) {
      test(`axe with contrast: ${path} (${scheme})`, async ({ browser }) => {
        const context = await browser.newContext({ colorScheme: scheme, reducedMotion: "reduce" });
        const page = await context.newPage();
        await page.goto(path);
        await scrollThrough(page);
        await expectNoSeriousA11yIssues(page);
        await context.close();
      });
    }
  }

  for (const width of [360, 768, 1280]) {
    test(`no side-scrolling at ${width} px`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      const page = await context.newPage();
      for (const path of ["/", "/how-it-works"]) {
        await page.goto(path);
        await scrollThrough(page);
        await expectNoSideScroll(page);
      }
      await context.close();
    });
  }

  test("the JavaScript sent to browsers holds no server secrets", async ({ page, request }) => {
    const scripts = new Set<string>();
    page.on("response", (r) => {
      if (r.url().endsWith(".js") && r.url().includes("/_next/")) scripts.add(r.url());
    });
    for (const path of ["/", "/how-it-works", "/sign-in"]) await page.goto(path);
    expect(scripts.size).toBeGreaterThan(0);
    // The real values from the environment (never printed), plus key-shaped strings.
    const secretNames = [
      "CLERK_SECRET_KEY",
      "CLERK_WEBHOOK_SIGNING_SECRET",
      "ENCRYPTION_KEY",
      "RAZORPAY_KEY_SECRET",
      "RAZORPAY_WEBHOOK_SECRET",
      "CORSAIR_API_KEY",
      "OPENAI_API_KEY",
      "GEMINI_API_KEY",
      "DATABASE_URL",
      "DATABASE_SYSTEM_URL",
      "DATABASE_MIGRATION_URL",
    ];
    const secrets = secretNames
      .map((name) => [name, process.env[name]] as const)
      .filter(([, value]) => value && value.length >= 8);
    for (const url of scripts) {
      const body = await (await request.get(url)).text();
      const leaked = secrets.filter(([, value]) => body.includes(value!)).map(([name]) => name);
      expect(leaked, url).toEqual([]);
      expect(/\bsk_(live|test)_[A-Za-z0-9]{8,}/.test(body), `${url} has a Clerk secret key`).toBe(
        false,
      );
      expect(/postgres(ql)?:\/\/[^"'\s]+@/.test(body), `${url} has a database URL`).toBe(false);
    }
  });

  test("security headers and the signed-out redirect", async ({ request }) => {
    const home = await request.get("/");
    const csp = home.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(home.headers()["x-frame-options"]).toBe("DENY");
    expect(home.headers()["x-content-type-options"]).toBe("nosniff");

    const app = await request.get("/app/inbox", { maxRedirects: 0 });
    expect([302, 307]).toContain(app.status());
    expect(app.headers().location).toContain("/sign-in");
  });
});
