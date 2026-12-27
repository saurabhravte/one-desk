/**
 * Accessibility pass (T9.4): axe on every signed-in route, rendered with the fake API.
 * Fails on any serious or critical issue. Colour contrast needs real layout, so it is
 * checked in the browser instead (e2e/public.spec.ts) and by the token test
 * (DESIGN §2); everything else axe knows is checked here.
 */
import { screen } from "@testing-library/react";
import axe from "axe-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeConversation, renderApp, resetApi, setMailbox } from "~/router/testing";

vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);
vi.mock("@clerk/nextjs", async () => (await import("~/router/test-api")).clerkMock);

const ROUTES = [
  "/app",
  "/app/inbox",
  "/app/inbox/thread-a11y",
  "/app/drafts",
  "/app/compose",
  "/app/calendar",
  "/app/ai",
  "/app/search?q=invoice",
  "/app/history",
  "/app/requests",
  "/app/integrations",
  "/app/apps",
  "/app/apps/drive",
  "/app/apps/docs",
  "/app/apps/sheets",
  "/app/apps/meet",
  "/app/apps/slack",
  "/app/apps/github",
  "/app/apps/jira",
  "/app/settings",
  "/app/settings/ai-key",
  "/app/settings/billing",
];

beforeEach(() => {
  resetApi();
  setMailbox([
    fakeConversation({ threadId: "thread-a11y", subject: "Contract for review" }),
    fakeConversation({ subject: "Lunch on Friday?", isUnread: false }),
  ]);
});

async function seriousIssues() {
  const result = await axe.run(document.body, {
    rules: {
      "color-contrast": { enabled: false },
      // jsdom has no layout, so axe can't tell what is scrollable.
      "scrollable-region-focusable": { enabled: false },
    },
    resultTypes: ["violations"],
  });
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map(
      (v) =>
        `${v.id} (${v.impact}): ${v.help}\n    ${v.nodes
          .slice(0, 3)
          .map((n) => n.html.slice(0, 160))
          .join("\n    ")}`,
    );
}

describe("accessibility: every page", () => {
  it("the check itself catches a real problem", async () => {
    await renderApp("/app");
    await screen.findAllByRole("heading", { level: 1 }, { timeout: 8_000 });
    const broken = document.createElement("button");
    broken.innerHTML = "<svg></svg>"; // no accessible name
    document.querySelector("main")!.append(broken);
    expect((await seriousIssues()).join("\n")).toContain("button-name");
    broken.remove();
  });

  it.each(ROUTES)("%s has no serious or critical axe issues", async (path) => {
    await renderApp(path);
    // Wait until the page has drawn its main heading.
    await screen.findAllByRole("heading", { level: 1 }, { timeout: 8_000 });
    await new Promise((r) => setTimeout(r, 150));
    expect(await seriousIssues()).toEqual([]);
  });
});
