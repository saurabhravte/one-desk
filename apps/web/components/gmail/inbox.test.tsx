/**
 * Inbox and thread (T3.4, T3.5, T3.7, T3.8; PRD FR-E1–E4): the list shows real mail,
 * filters by tab and folder, quick actions change things at once with Undo, Gmail
 * refusing a change puts it back, the keyboard works, and a conversation opens with
 * its plain-text body and is marked read quietly.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, fakeConversation, mail, renderApp, resetApi, setMailbox } from "~/router/testing";

vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);
vi.mock("@clerk/nextjs", async () => (await import("~/router/test-api")).clerkMock);

// Radix menus use pointer capture and scrollIntoView, which jsdom lacks.
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => undefined;
Element.prototype.scrollIntoView ??= () => undefined;

// jsdom has no layout, so the virtual list would see a 0 px scroller and draw no rows.
for (const [prop, size] of [
  ["clientHeight", 800],
  ["clientWidth", 400],
] as const) {
  const base = Object.getOwnPropertyDescriptor(Element.prototype, prop)!;
  Object.defineProperty(HTMLElement.prototype, prop, {
    configurable: true,
    get(this: HTMLElement) {
      return this.dataset.testid === "conversation-scroller" ? size : base.get!.call(this);
    },
  });
}

beforeEach(() => {
  resetApi();
});

const rows = () =>
  within(screen.getByRole("list", { name: "Conversations" })).queryAllByRole("listitem");
const rowFor = async (subject: string) =>
  (await screen.findByText(subject)).closest<HTMLElement>("[role=listitem]")!;
const subjects = () => rows().map((r) => r.querySelector("a")?.textContent ?? "");

function twoConversations() {
  setMailbox([
    fakeConversation({ threadId: "t_budget", subject: "Budget for March", fromName: "Asha Rao" }),
    fakeConversation({
      threadId: "t_lunch",
      subject: "Lunch on Friday?",
      fromName: "Ravi Menon",
      isUnread: false,
      labelIds: ["INBOX"],
      messageCount: 3,
    }),
  ]);
}

describe("the inbox list", () => {
  it("shows each conversation with sender, subject, count and unread state, and checks for new mail", async () => {
    twoConversations();
    await renderApp("/app/inbox");
    expect(await screen.findByRole("heading", { level: 1, name: "Inbox" })).toBeTruthy();
    const budget = await rowFor("Budget for March");
    expect(within(budget).getByText("Asha Rao")).toBeTruthy();
    expect(within(budget).getByText(", unread")).toBeTruthy();
    const lunch = await rowFor("Lunch on Friday?");
    expect(within(lunch).getByText("(3)")).toBeTruthy();
    expect(within(lunch).queryByText(", unread")).toBeNull();
    expect(api.gmailSync).toHaveBeenCalled();
    expect(screen.getByText("Pick a conversation to read it here.")).toBeTruthy();
  });

  it("asks to connect Gmail when it isn't connected", async () => {
    setMailbox([], { connected: false });
    await renderApp("/app/inbox");
    expect(await screen.findByText("Connect Gmail to see your mail here")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Connect Gmail" }).getAttribute("href")).toBe(
      "/app/integrations",
    );
  });

  it("says mail is on its way while the first import runs", async () => {
    setMailbox([], { importing: true });
    await renderApp("/app/inbox");
    expect(await screen.findByText("Bringing in your mail…")).toBeTruthy();
  });

  it("explains empty views in plain words", async () => {
    setMailbox([]);
    await renderApp("/app/inbox");
    expect(await screen.findByText("You're all caught up")).toBeTruthy();
    await renderApp("/app/inbox?view=urgent");
    expect(await screen.findByText("Nothing marked urgent")).toBeTruthy();
    expect(screen.getAllByText(/every message counts as Normal/).length).toBeGreaterThan(0);
  });

  it("ignores a folder that doesn't exist in the address", async () => {
    twoConversations();
    await renderApp("/app/inbox?view=spam");
    expect(await screen.findByRole("heading", { level: 1, name: "Inbox" })).toBeTruthy();
    await rowFor("Budget for March");
    expect(api.gmailList.mock.calls.every(([input]) => input.view === "inbox")).toBe(true);
  });

  it("filters by tab", async () => {
    twoConversations();
    const user = userEvent.setup();
    const { router } = await renderApp("/app/inbox");
    await rowFor("Lunch on Friday?");
    await user.click(screen.getByRole("link", { name: "Unread" }));
    await waitFor(() => expect(subjects()).toHaveLength(1));
    expect(subjects()[0]).toContain("Budget for March");
    expect(router.state.location.search).toEqual({ view: "unread" });
    expect(screen.getByRole("link", { name: "Unread" }).getAttribute("aria-current")).toBe("page");
  });

  it("opens other folders from the title menu, and offers Restore in Trash", async () => {
    setMailbox([
      fakeConversation({ subject: "Old invoice", labelIds: ["TRASH"], isUnread: false }),
      fakeConversation({ subject: "Still here" }),
    ]);
    const user = userEvent.setup();
    const { router } = await renderApp("/app/inbox");
    await rowFor("Still here");
    await user.click(screen.getByRole("button", { name: /Choose a folder/ }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Trash" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Trash" })).toBeTruthy();
    expect(router.state.location.search).toEqual({ view: "trash" });
    const row = await rowFor("Old invoice");
    expect(within(row).getByRole("button", { name: "Restore" })).toBeTruthy();
    expect(screen.queryByText("Still here")).toBeNull();
  });

  it("hands search words to the search page", async () => {
    twoConversations();
    const user = userEvent.setup();
    const { router } = await renderApp("/app/inbox");
    await user.type(
      screen.getByRole("searchbox", { name: "Search mail" }),
      "  invoice march {Enter}",
    );
    await waitFor(() => expect(router.state.location.pathname).toBe("/search"));
    expect(router.state.location.search).toEqual({ q: "invoice march" });
  });
});

describe("quick actions", () => {
  it("archives at once, says so, and Undo brings it back", async () => {
    twoConversations();
    const user = userEvent.setup();
    await renderApp("/app/inbox");
    const row = await rowFor("Budget for March");
    await user.click(within(row).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(screen.queryByText("Budget for March")).toBeNull());
    expect(api.gmailAction).toHaveBeenCalledWith("archive", { threadIds: ["t_budget"] });
    expect(await screen.findByText("Conversation archived.")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Budget for March")).toBeTruthy();
    expect(api.gmailAction).toHaveBeenCalledWith("unarchive", { threadIds: ["t_budget"] });
  });

  it("puts things back and says so when Gmail refuses", async () => {
    twoConversations();
    api.gmailAction.mockRejectedValueOnce(new Error("boom"));
    const user = userEvent.setup();
    await renderApp("/app/inbox");
    const row = await rowFor("Budget for March");
    await user.click(within(row).getByRole("button", { name: "Move to trash" }));
    expect(await screen.findByText("Gmail didn't accept that change. Try again.")).toBeTruthy();
    expect(await screen.findByText("Budget for March")).toBeTruthy();
    expect(mail.conversations.find((c) => c.threadId === "t_budget")?.labelIds).toContain("INBOX");
  });

  it("stars and marks read from the row", async () => {
    twoConversations();
    const user = userEvent.setup();
    await renderApp("/app/inbox");
    const row = await rowFor("Budget for March");
    await user.click(within(row).getByRole("button", { name: "Star" }));
    expect(await within(row).findByRole("button", { name: "Remove star" })).toBeTruthy();
    expect(within(row).getByLabelText("Starred")).toBeTruthy();
    await user.click(within(row).getByRole("button", { name: "Mark as read" }));
    expect(await within(row).findByRole("button", { name: "Mark as unread" })).toBeTruthy();
    expect(api.gmailAction).toHaveBeenCalledWith("star", {
      threadIds: ["t_budget"],
      starred: true,
    });
    expect(api.gmailAction).toHaveBeenCalledWith("markRead", {
      threadIds: ["t_budget"],
      read: true,
      auto: false,
    });
  });

  it("works from the keyboard: j/k move, s stars, e archives", async () => {
    twoConversations();
    const user = userEvent.setup();
    await renderApp("/app/inbox");
    const first = (await rowFor("Budget for March")).querySelector("a")!;
    act(() => first.focus());
    await user.keyboard("j");
    const second = (await rowFor("Lunch on Friday?")).querySelector("a")!;
    await waitFor(() => expect(document.activeElement).toBe(second));
    await user.keyboard("k");
    await waitFor(() => expect(document.activeElement).toBe(first));
    await user.keyboard("s");
    await waitFor(() =>
      expect(api.gmailAction).toHaveBeenCalledWith("star", {
        threadIds: ["t_budget"],
        starred: true,
      }),
    );
    await user.keyboard("e");
    await waitFor(() =>
      expect(api.gmailAction).toHaveBeenCalledWith("archive", { threadIds: ["t_budget"] }),
    );
  });
});

describe("a conversation", () => {
  it("opens with its plain-text body and is marked read without a toast", async () => {
    twoConversations();
    await renderApp("/app/inbox/t_budget");
    expect(await screen.findByRole("heading", { level: 1, name: "Budget for March" })).toBeTruthy();
    expect(screen.getByText("Full body of Budget for March")).toBeTruthy();
    await waitFor(() =>
      expect(api.gmailAction).toHaveBeenCalledWith("markRead", {
        threadIds: ["t_budget"],
        read: true,
        auto: true,
      }),
    );
    expect(screen.queryByText(/marked as read/)).toBeNull();
  });

  it("lets you set its priority, which the assistant then leaves alone (T5.2)", async () => {
    const user = userEvent.setup();
    twoConversations();
    await renderApp("/app/inbox/t_budget");
    await screen.findByRole("heading", { level: 1, name: "Budget for March" });
    await user.click(screen.getByRole("button", { name: /^Priority: .*\. Change$/ }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Urgent" }));
    expect(api.setPriority).toHaveBeenCalledWith({ threadId: "t_budget", level: "urgent" });
    expect(await screen.findByText("Marked as urgent.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Priority: Urgent. Change" })).toBeTruthy();
  });

  it("says when it is showing the copy OneDesk saved", async () => {
    twoConversations();
    mail.threads.set("t_lunch", {
      ...(await api.gmailThread({ threadId: "t_lunch" })),
      offline: true,
    });
    await renderApp("/app/inbox/t_lunch");
    expect(
      await screen.findByText("Gmail couldn't be reached, so this is the copy OneDesk saved."),
    ).toBeTruthy();
    expect(api.gmailAction).not.toHaveBeenCalled();
  });

  it("explains a conversation that has gone", async () => {
    setMailbox([]);
    await renderApp("/app/inbox/t_missing");
    expect(
      await screen.findByRole("heading", { name: "This conversation didn't load" }),
    ).toBeTruthy();
  });

  it("archives from the toolbar and adds a label from the label menu", async () => {
    twoConversations();
    const user = userEvent.setup();
    await renderApp("/app/inbox/t_lunch");
    const bar = await screen.findByRole("toolbar", { name: "Conversation actions" });
    await user.click(within(bar).getByRole("button", { name: "Labels" }));
    await user.click(await screen.findByRole("menuitemcheckbox", { name: "Clients" }));
    await waitFor(() =>
      expect(api.gmailAction).toHaveBeenCalledWith("setLabel", {
        threadIds: ["t_lunch"],
        labelId: "Label_1",
        on: true,
      }),
    );
    await user.click(within(bar).getByRole("button", { name: "Archive" }));
    expect(await screen.findByText("Conversation archived.")).toBeTruthy();
    expect(api.gmailAction).toHaveBeenCalledWith("archive", { threadIds: ["t_lunch"] });
  });
});
