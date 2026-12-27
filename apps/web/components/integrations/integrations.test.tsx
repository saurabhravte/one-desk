/**
 * Connect apps (T2.4, T2.5, T2.8; PRD FR-I1–I4): a non-technical person can follow
 * the guide to connect Gmail, sees honest status, gets asked before disconnecting,
 * is told when an app needs reconnecting, and lands back where they started.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TRPCClientError } from "@trpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, fakeIntegrations, fakeSummary, renderApp, resetApi } from "~/router/testing";

vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);
vi.mock("@clerk/nextjs", async () => (await import("~/router/test-api")).clerkMock);
const browser = vi.hoisted(() => ({ openUrl: vi.fn(), replaceUrl: vi.fn() }));
vi.mock("~/lib/browser", () => browser);

beforeEach(() => {
  resetApi();
  browser.openUrl.mockReset();
  browser.replaceUrl.mockReset();
});

const card = async (name: string) => screen.findByRole("listitem", { name });

describe("the Connect apps page", () => {
  it("lists every app ready to connect (Phase 6), with nothing left as coming soon", async () => {
    await renderApp("/app/integrations");
    const ready = await screen.findByRole("region", { name: "Ready to connect" });
    expect(
      within(ready)
        .getAllByRole("listitem")
        .map((li) => li.getAttribute("aria-label")),
    ).toEqual([
      "Gmail",
      "Google Calendar",
      "Google Meet",
      "Google Drive",
      "Google Sheets",
      "Google Docs",
      "Slack",
      "GitHub",
      "Jira",
    ]);
    expect(screen.queryByRole("region", { name: "Coming soon" })).toBeNull();
  });

  it("explains each app's own sign-in page in the guide and on Disconnect", async () => {
    api.integrations.mockResolvedValue(fakeIntegrations({ jira: { status: "connected" } }));
    const user = userEvent.setup();
    await renderApp("/app/integrations");
    await user.click(within(await card("Jira")).getByRole("button", { name: "Disconnect" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Disconnect Jira?" });
    expect(within(dialog).getByText(/stop showing your Jira issues/)).toBeTruthy();
    expect(
      within(dialog)
        .getByRole("link", { name: /Atlassian's connected apps page/ })
        .getAttribute("href"),
    ).toBe("https://id.atlassian.com/manage-profile/apps");
  });

  it("explains when this server can't connect apps, and disables Connect", async () => {
    api.integrations.mockResolvedValue(fakeIntegrations({}, false));
    await renderApp("/app/integrations");
    expect(await screen.findByText("Connecting apps isn't set up yet")).toBeTruthy();
    expect(
      (
        within(await card("Gmail")).getByRole("button", {
          name: "Connect Gmail",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
});

describe("connecting Gmail with the step-by-step guide", () => {
  it("walks through three steps, then sends the browser to the Hub", async () => {
    const user = userEvent.setup();
    await renderApp("/app/integrations");
    await user.click(within(await card("Gmail")).getByRole("button", { name: "Connect Gmail" }));

    const sheet = await screen.findByRole("dialog", { name: "Connect Gmail" });
    expect(within(sheet).getByText("Step 1 of 3")).toBeTruthy();
    expect(within(sheet).getByText("Send, reply or archive only when you ask it to")).toBeTruthy();
    await user.click(within(sheet).getByRole("button", { name: "Next" }));
    expect(within(sheet).getByText("Step 2 of 3")).toBeTruthy();
    expect(within(sheet).getByText(/OneDesk never sees it/)).toBeTruthy();
    await user.click(within(sheet).getByRole("button", { name: "Back" }));
    expect(within(sheet).getByText("Step 1 of 3")).toBeTruthy();
    await user.click(within(sheet).getByRole("button", { name: "Next" }));
    await user.click(within(sheet).getByRole("button", { name: "Next" }));
    expect(within(sheet).getByText("Step 3 of 3")).toBeTruthy();

    expect(api.createConnectLink).not.toHaveBeenCalled();
    await user.click(within(sheet).getByRole("button", { name: "Continue to Google" }));
    await vi.waitFor(() =>
      expect(browser.openUrl).toHaveBeenCalledWith("https://hub.corsair.test/connect/abc"),
    );
    expect(api.createConnectLink).toHaveBeenCalledWith({ provider: "gmail" });
  });

  it("shows the API's plain message when connecting can't start", async () => {
    api.createConnectLink.mockRejectedValue(
      Object.assign(new TRPCClientError("We couldn't reach Corsair. Try again."), {
        data: { httpStatus: 502 },
      }),
    );
    const user = userEvent.setup();
    await renderApp("/app/integrations");
    await user.click(
      within(await card("Google Calendar")).getByRole("button", {
        name: "Connect Google Calendar",
      }),
    );
    const sheet = await screen.findByRole("dialog", { name: "Connect Google Calendar" });
    for (let i = 0; i < 2; i++)
      await user.click(within(sheet).getByRole("button", { name: "Next" }));
    await user.click(within(sheet).getByRole("button", { name: "Continue to Google" }));
    expect(await within(sheet).findByText("We couldn't reach Corsair. Try again.")).toBeTruthy();
    expect(browser.openUrl).not.toHaveBeenCalled();
  });

  it("says it's waiting while Google confirms", async () => {
    api.integrations.mockResolvedValue(fakeIntegrations({ gmail: { status: "connecting" } }));
    await renderApp("/app/integrations");
    const gmail = await card("Gmail");
    expect(within(gmail).getByText("Connecting…")).toBeTruthy();
    expect(within(gmail).getByText(/Waiting for Google to confirm/)).toBeTruthy();
  });
});

describe("a connected app", () => {
  beforeEach(() => {
    api.integrations.mockResolvedValue(
      fakeIntegrations({
        gmail: {
          status: "connected",
          accountEmail: "priya@gmail.test",
          connectedAt: new Date().toISOString(),
        },
      }),
    );
  });

  it("shows the address and status, in the card and the sidebar", async () => {
    await renderApp("/app/integrations");
    const gmail = await card("Gmail");
    expect(within(gmail).getByText("Connected")).toBeTruthy();
    expect(within(gmail).getByText("priya@gmail.test")).toBeTruthy();
    const sidebarApps = screen.getByRole("list", { name: "Connected apps" });
    expect(within(sidebarApps).getByRole("link", { name: "Gmail" }).getAttribute("href")).toBe(
      "/app/inbox",
    );
    expect(screen.getAllByText("priya@gmail.test").length).toBeGreaterThanOrEqual(2);
  });

  it("asks before disconnecting, then disconnects", async () => {
    const user = userEvent.setup();
    await renderApp("/app/integrations");
    await user.click(within(await card("Gmail")).getByRole("button", { name: "Disconnect" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Disconnect Gmail?" });
    expect(
      within(dialog)
        .getByRole("link", { name: /Google's connected apps page/ })
        .getAttribute("href"),
    ).toBe("https://myaccount.google.com/connections");
    expect(api.disconnect).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    await vi.waitFor(() => expect(api.disconnect).toHaveBeenCalledWith({ provider: "gmail" }));
    expect(await screen.findByText("Gmail disconnected.")).toBeTruthy();
  });

  it("cancelling keeps it connected", async () => {
    const user = userEvent.setup();
    await renderApp("/app/integrations");
    await user.click(within(await card("Gmail")).getByRole("button", { name: "Disconnect" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(api.disconnect).not.toHaveBeenCalled();
  });
});

describe("needs reconnecting (T2.5)", () => {
  beforeEach(() => {
    api.integrations.mockResolvedValue(
      fakeIntegrations({
        gmail: {
          status: "needs_reconnect",
          errorMessage: "OneDesk can't reach Gmail any more. Reconnect to keep it working.",
        },
      }),
    );
  });

  it("puts a banner on other pages that reconnects and comes back there", async () => {
    const user = userEvent.setup();
    await renderApp("/app/calendar");
    const banner = await screen.findByText(
      "Gmail needs reconnecting. OneDesk can't reach it any more.",
    );
    await user.click(screen.getByRole("button", { name: "Reconnect Gmail" }));
    const sheet = await screen.findByRole("dialog", { name: "Reconnect Gmail" });
    for (let i = 0; i < 2; i++)
      await user.click(within(sheet).getByRole("button", { name: "Next" }));
    await user.click(within(sheet).getByRole("button", { name: "Continue to Google" }));
    await vi.waitFor(() =>
      expect(api.createConnectLink).toHaveBeenCalledWith({
        provider: "gmail",
        returnTo: "/app/calendar",
      }),
    );
    expect(banner).toBeTruthy();
  });

  it("explains it on the card, without a banner on the Connect apps page", async () => {
    await renderApp("/app/integrations");
    const gmail = await card("Gmail");
    expect(within(gmail).getByText("Needs reconnecting")).toBeTruthy();
    expect(within(gmail).getByText(/can't reach Gmail any more/)).toBeTruthy();
    expect(within(gmail).getByRole("button", { name: "Reconnect Gmail" })).toBeTruthy();
    expect(screen.queryByText(/needs reconnecting\. OneDesk/)).toBeNull();
  });
});

describe("coming back from the Hub", () => {
  it("confirms and continues to the saved page", async () => {
    api.finishConnect.mockResolvedValue({
      returnTo: "http://localhost:3000/app/inbox",
      provider: "gmail",
      status: "connected",
    });
    const { router } = await renderApp("/app/integrations/return");
    expect(await screen.findByText("Gmail connected.")).toBeTruthy();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/inbox"));
    expect(api.finishConnect).toHaveBeenCalledOnce();
  });

  it("hands off to the mobile app with a full-page redirect", async () => {
    api.finishConnect.mockResolvedValue({
      returnTo: "onedesk://integrations/done",
      provider: "google_calendar",
      status: "connecting",
    });
    await renderApp("/app/integrations/return");
    await vi.waitFor(() =>
      expect(browser.replaceUrl).toHaveBeenCalledWith("onedesk://integrations/done"),
    );
    expect(
      await screen.findByText(/Google Calendar will show as connected in a moment/),
    ).toBeTruthy();
  });

  it("offers a way back when finishing fails", async () => {
    api.finishConnect.mockRejectedValue(new Error("boom"));
    await renderApp("/app/integrations/return");
    expect(
      await screen.findByRole("heading", { name: "We couldn't finish connecting" }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to Connect apps" }).getAttribute("href")).toBe(
      "/app/integrations",
    );
  });
});

describe("setup checklist on the home page (T2.8)", () => {
  it("shows real progress and links each open step to Connect apps", async () => {
    api.summary.mockResolvedValue(fakeSummary({ gmail: { connected: true } }));
    await renderApp("/app");
    const checklist = await screen.findByRole("region", { name: "Get set up" });
    expect(within(checklist).getByText(/2 of 3 done/)).toBeTruthy();
    expect(within(checklist).getByText("Connect Gmail").textContent).toBe("Connect Gmail (done)");
    expect(within(checklist).getByText("Connect Google Calendar").textContent).toBe(
      "Connect Google Calendar (to do)",
    );
    expect(
      within(checklist).getByRole("link", { name: "Connect Calendar" }).getAttribute("href"),
    ).toBe("/app/integrations");
    expect(within(checklist).queryByRole("link", { name: "Connect Gmail" })).toBeNull();
  });

  it("doesn't show made-up counts for an app that's connected but not synced yet", async () => {
    api.summary.mockResolvedValue(fakeSummary({ gmail: { connected: true } }));
    await renderApp("/app");
    const stats = await screen.findByRole("region", { name: "At a glance" });
    expect(within(stats).getByText("Shows up once your mail syncs")).toBeTruthy();
    expect(within(stats).queryByText("0 urgent")).toBeNull();
  });

  it("can be hidden, and stays hidden", async () => {
    const user = userEvent.setup();
    await renderApp("/app");
    const checklist = await screen.findByRole("region", { name: "Get set up" });
    await user.click(within(checklist).getByRole("button", { name: "Hide the setup checklist" }));
    expect(screen.queryByRole("region", { name: "Get set up" })).toBeNull();
    expect(api.dismissChecklist).toHaveBeenCalledOnce();
  });

  it.each([
    ["everything is connected", { gmail: { connected: true }, calendar: { connected: true } }],
    ["it was hidden before", { onboarding: { checklistDismissed: true } }],
  ])("is gone when %s", async (_label, overrides) => {
    api.summary.mockResolvedValue(fakeSummary(overrides));
    await renderApp("/app");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("region", { name: "Get set up" })).toBeNull();
  });
});
