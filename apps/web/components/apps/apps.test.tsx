/**
 * The Phase 6 app pages (T6.1–T6.8): every app is reachable from one hub; an app that
 * isn't connected explains itself and offers the same Connect guide; reads show plainly;
 * and nothing is written to an app until the person confirms exactly what will happen.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, fakeIntegrations, renderApp, resetApi } from "~/router/testing";

vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);
vi.mock("@clerk/nextjs", async () => (await import("~/router/test-api")).clerkMock);
const browser = vi.hoisted(() => ({ openUrl: vi.fn(), replaceUrl: vi.fn() }));
vi.mock("~/lib/browser", () => browser);

type Provider = Parameters<typeof fakeIntegrations>[0] extends infer T
  ? keyof NonNullable<T>
  : never;

function connect(...providers: Provider[]) {
  api.integrations.mockResolvedValue(
    fakeIntegrations(
      Object.fromEntries(providers.map((p) => [p, { status: "connected" as const }])),
    ),
  );
}

beforeEach(() => {
  resetApi();
  browser.openUrl.mockReset();
});

describe("the Apps hub", () => {
  it("lists every app with its status, and is in the main navigation", async () => {
    connect("slack");
    await renderApp("/app/apps");
    expect(await screen.findByRole("heading", { name: "Apps", level: 1 })).toBeTruthy();
    const slack = await screen.findByRole("listitem", { name: "Slack" });
    expect(within(slack).getByText("Open")).toBeTruthy();
    expect(within(screen.getByRole("listitem", { name: "Jira" })).getByText("Set up")).toBeTruthy();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThanOrEqual(9);
    const nav = screen.getByRole("link", { name: "Apps" });
    expect(nav.getAttribute("aria-current")).toBe("page");
  });
});

describe("an app that isn't connected", () => {
  it("explains what it will do and opens the Connect guide, coming back to this page", async () => {
    const user = userEvent.setup();
    await renderApp("/app/apps/slack");
    expect(await screen.findByText("Connect Slack to use it here")).toBeTruthy();
    expect(screen.getByText("Post a message only when you confirm it")).toBeTruthy();
    expect(api.slackChannels).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Connect Slack" }));
    const sheet = await screen.findByRole("dialog", { name: "Connect Slack" });
    await user.click(within(sheet).getByRole("button", { name: "Next" }));
    expect(within(sheet).getByText("Allow access at Slack")).toBeTruthy();
    await user.click(within(sheet).getByRole("button", { name: "Next" }));
    await user.click(within(sheet).getByRole("button", { name: "Continue to Slack" }));
    await waitFor(() =>
      expect(api.createConnectLink).toHaveBeenCalledWith({
        provider: "slack",
        returnTo: "/app/apps/slack",
      }),
    );
    expect(browser.openUrl).toHaveBeenCalledWith("https://hub.corsair.test/connect/abc");
  });
});

describe("Slack", () => {
  it("shows the channel's messages and posts only after confirming", async () => {
    connect("slack");
    const user = userEvent.setup();
    await renderApp("/app/apps/slack");
    expect(await screen.findByText("Ship it")).toBeTruthy();
    expect(api.slackHistory).toHaveBeenCalledWith({ channel: "C0123456" });

    await user.type(screen.getByLabelText("Message to #general"), "Standup at 10:30");
    await user.click(screen.getByRole("button", { name: "Post…" }));
    let dialog = await screen.findByRole("alertdialog", { name: "Post in #general?" });
    expect(within(dialog).getByText("Standup at 10:30")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Go back" }));
    expect(api.slackPost).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Post…" }));
    dialog = await screen.findByRole("alertdialog", { name: "Post in #general?" });
    await user.click(within(dialog).getByRole("button", { name: "Post" }));
    await waitFor(() =>
      expect(api.slackPost).toHaveBeenCalledWith({ channel: "C0123456", text: "Standup at 10:30" }),
    );
    expect(await screen.findByText("Posted in #general.")).toBeTruthy();
  });

  it("says why it couldn't post, in plain words", async () => {
    connect("slack");
    api.slackPost.mockRejectedValue(
      Object.assign(new Error("Join that channel in Slack first."), {
        name: "TRPCClientError",
        data: { httpStatus: 412 },
      }),
    );
    const user = userEvent.setup();
    await renderApp("/app/apps/slack");
    await user.type(await screen.findByLabelText("Message to #general"), "hi");
    await user.click(screen.getByRole("button", { name: "Post…" }));
    await user.click(await screen.findByRole("button", { name: "Post" }));
    expect(await screen.findByText("Join that channel in Slack first.")).toBeTruthy();
  });
});

describe("Google Sheets", () => {
  it("shows a tab as a table and adds a row after confirming", async () => {
    connect("google_sheets");
    const user = userEvent.setup();
    await renderApp("/app/apps/sheets");
    await user.click(await screen.findByRole("button", { name: /Budget 2027/ }));
    expect(await screen.findByRole("cell", { name: "Pens" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Q1" }).getAttribute("aria-selected")).toBe("true");

    await user.type(screen.getByLabelText("Item"), "=HACK()");
    await user.type(screen.getByLabelText("Cost"), "5");
    await user.click(screen.getByRole("button", { name: "Add row…" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Add this row to “Q1”?" });
    await user.click(within(dialog).getByRole("button", { name: "Add row" }));
    await waitFor(() =>
      expect(api.sheetsAppend).toHaveBeenCalledWith({
        spreadsheetId: "1AbCdEfGhIjKlMnOpQrStUv",
        sheet: "Q1",
        values: ["=HACK()", "5"],
      }),
    );
  });
});

describe("Google Drive, Docs and Meet", () => {
  it("searches Drive and links only to safe addresses", async () => {
    connect("google_drive");
    const user = userEvent.setup();
    await renderApp("/app/apps/drive");
    const link = await screen.findByRole("link", { name: /Budget 2027/ });
    expect(link.getAttribute("href")).toBe("https://docs.google.com/spreadsheets/d/f1");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.queryByRole("link", { name: /Odd link/ })).toBeNull();

    await user.type(screen.getByLabelText("Search files"), "budget{Enter}");
    await waitFor(() => expect(api.driveList).toHaveBeenLastCalledWith({ query: "budget" }));
  });

  it("reads a document and creates one only after confirming", async () => {
    connect("google_docs");
    const user = userEvent.setup();
    await renderApp("/app/apps/docs");
    await user.click(await screen.findByRole("button", { name: /Launch plan/ }));
    expect(await screen.findByText("Ship on Monday.")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "New document" }));
    const sheet = await screen.findByRole("dialog", { name: "New document" });
    await user.type(within(sheet).getByLabelText("Title"), "Notes");
    await user.click(within(sheet).getByRole("button", { name: "Create document…" }));
    await user.click(await screen.findByRole("button", { name: "Create document" }));
    await waitFor(() =>
      expect(api.docsCreate).toHaveBeenCalledWith({ title: "Notes", markdown: "" }),
    );
  });

  it("makes a Meet link to copy", async () => {
    connect("google_meet");
    const user = userEvent.setup();
    await renderApp("/app/apps/meet");
    expect(await screen.findByText("No recent meetings yet.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Make a meeting link" }));
    expect(
      await screen.findByRole("link", { name: /meet\.google\.com\/abc-defg-hij/ }),
    ).toBeTruthy();
  });
});

describe("GitHub and Jira", () => {
  it("lists your issues and opens a new one after checking the repository", async () => {
    connect("github");
    const user = userEvent.setup();
    await renderApp("/app/apps/github");
    expect(await screen.findByText("acme/app #42")).toBeTruthy();
    await user.click(screen.getByRole("tab", { name: "Pull requests" }));
    await waitFor(() => expect(api.githubMine).toHaveBeenLastCalledWith({ kind: "prs" }));

    await user.click(screen.getByRole("button", { name: "New issue" }));
    const sheet = await screen.findByRole("dialog", { name: "New issue" });
    await user.type(within(sheet).getByLabelText("Repository"), "not a repo");
    await user.type(within(sheet).getByLabelText("Title"), "Bug");
    await user.click(within(sheet).getByRole("button", { name: "Open issue…" }));
    expect(await screen.findByText("Write the repository as owner/name.")).toBeTruthy();

    await user.clear(within(sheet).getByLabelText("Repository"));
    await user.type(within(sheet).getByLabelText("Repository"), "acme/app");
    await user.click(within(sheet).getByRole("button", { name: "Open issue…" }));
    await user.click(await screen.findByRole("button", { name: "Open issue" }));
    await waitFor(() =>
      expect(api.githubCreate).toHaveBeenCalledWith({ repo: "acme/app", title: "Bug", body: "" }),
    );
  });

  it("moves a Jira issue only to a move Jira offers, after confirming", async () => {
    connect("jira");
    const user = userEvent.setup();
    await renderApp("/app/apps/jira");
    expect(await screen.findByText(/OPS-7 · Rotate keys/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Move…" }));
    await user.click(await screen.findByRole("menuitem", { name: "Done" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Move OPS-7 to “Done”?" });
    await user.click(within(dialog).getByRole("button", { name: "Move issue" }));
    await waitFor(() =>
      expect(api.jiraTransition).toHaveBeenCalledWith({
        key: "OPS-7",
        transitionId: "31",
        transitionName: "Done",
      }),
    );
  });

  it("shows a failed read with a way to try again", async () => {
    connect("jira");
    const down = Object.assign(new Error("Jira didn't answer. Try again in a minute."), {
      name: "TRPCClientError",
      data: { httpStatus: 502 },
    });
    // Server errors are retried once automatically before the page shows them.
    api.jiraMine.mockRejectedValueOnce(down).mockRejectedValueOnce(down);
    const user = userEvent.setup();
    await renderApp("/app/apps/jira");
    expect(
      await screen.findByText("Jira didn't answer. Try again in a minute.", {}, { timeout: 5000 }),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/OPS-7 · Rotate keys/)).toBeTruthy();
  });
});
