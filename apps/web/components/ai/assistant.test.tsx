/**
 * The assistant page (T5.7, T5.8; D18; T5.9): the no-key state, sending (Enter, the
 * suggestions, a new conversation in the address), previews with Approve behind a
 * confirmation, Cancel and Edit, strangers flagged, the History panel, deleting.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ai,
  api,
  fakeAgentMessage,
  fakeAiProviders,
  renderApp,
  resetApi,
  SAMPLE_APP_ACTION,
  SAMPLE_EMAIL_ACTION,
  SAMPLE_EVENT_ACTION,
  setConversation,
} from "~/router/testing";

vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);
vi.mock("@clerk/nextjs", async () => (await import("~/router/test-api")).clerkMock);

const KEY = {
  last4: "WXYZ",
  model: "gpt-6-luna",
  createdAt: "2026-12-20T10:00:00.000Z",
  lastUsedAt: null,
};

beforeEach(() => {
  resetApi();
  ai.state = fakeAiProviders({ openai: KEY });
});

const composer = () => screen.getByLabelText<HTMLTextAreaElement>("Message the assistant");
const card = (name: string) => screen.findByRole("article", { name });

describe("the assistant page", () => {
  it("explains what's needed when there's no AI key, and locks the composer", async () => {
    ai.state = fakeAiProviders();
    await renderApp("/app/ai");
    expect(await screen.findByText("The assistant needs an AI key")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add your AI key" }).getAttribute("href")).toBe(
      "/app/settings/ai-key",
    );
    expect(screen.getByRole("link", { name: "See Pro" })).toBeTruthy();
    expect(composer().disabled).toBe(true);
    for (const s of screen.getAllByRole("button", { name: /calendar|mail|attention|Invite/ })) {
      expect((s as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it("sends with Enter, keeps Shift+Enter for new lines, and opens the new conversation", async () => {
    const user = userEvent.setup();
    await renderApp("/app/ai");
    await screen.findByRole("heading", { name: "Ask in plain words" });
    await user.type(composer(), "First line{Shift>}{Enter}{/Shift}second line");
    expect(composer().value).toBe("First line\nsecond line");
    await user.type(composer(), "{Enter}");
    expect(api.aiSend).toHaveBeenCalledWith({ text: "First line\nsecond line" });
    const log = await screen.findByRole("log", { name: "Conversation" });
    expect(await within(log).findByText("Sure.")).toBeTruthy();
    expect(composer().value).toBe("");
    // The next message goes to the same conversation.
    await user.type(composer(), "And tomorrow?{Enter}");
    await waitFor(() =>
      expect(api.aiSend).toHaveBeenLastCalledWith({
        sessionId: "5e551000-0000-4000-8000-000000000001",
        text: "And tomorrow?",
      }),
    );
  });

  it("starts from a suggestion", async () => {
    const user = userEvent.setup();
    await renderApp("/app/ai");
    await user.click(await screen.findByRole("button", { name: "What needs my attention today?" }));
    expect(api.aiSend).toHaveBeenCalledWith({ text: "What needs my attention today?" });
  });

  it("keeps the message when sending fails, and says why", async () => {
    const user = userEvent.setup();
    api.aiSend.mockRejectedValueOnce(
      Object.assign(
        new Error("You're sending messages too quickly. Wait a minute and try again."),
        {
          name: "TRPCClientError",
          data: { httpStatus: 429 },
        },
      ),
    );
    await renderApp("/app/ai");
    await screen.findByRole("heading", { name: "Ask in plain words" });
    await user.type(composer(), "Hello{Enter}");
    expect(
      await screen.findByText("You're sending messages too quickly. Wait a minute and try again."),
    ).toBeTruthy();
    expect(composer().value).toBe("Hello");
  });
});

describe("previews", () => {
  it("shows an email preview and sends it only after confirming", async () => {
    const user = userEvent.setup();
    const id = setConversation([
      fakeAgentMessage({ role: "user", content: "Email Sam the agenda" }),
      fakeAgentMessage({
        role: "action",
        content: "Email to sam@example.com",
        action: SAMPLE_EMAIL_ACTION,
        actionStatus: "pending",
      }),
    ]);
    await renderApp(`/app/ai?session=${id}`);
    const preview = await card("Email to send");
    expect(within(preview).getByText("Waiting for you")).toBeTruthy();
    expect(within(preview).getByText("Agenda for tomorrow")).toBeTruthy();
    expect(within(preview).getByText(/1\. Budget/)).toBeTruthy();

    await user.click(within(preview).getByRole("button", { name: "Approve…" }));
    const dialog = await screen.findByRole("alertdialog", {
      name: "Send this email to sam@example.com?",
    });
    await user.click(within(dialog).getByRole("button", { name: "Go back" }));
    expect(api.aiApprove).not.toHaveBeenCalled();

    await user.click(within(preview).getByRole("button", { name: "Approve…" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Send" }),
    );
    expect(api.aiApprove).toHaveBeenCalledWith({ messageId: expect.any(String) });
    expect(await within(preview).findByText("Done")).toBeTruthy();
    expect(within(preview).queryByRole("button", { name: "Approve…" })).toBeNull();
  });

  it("flags people you've never written to, on the card and in the confirmation", async () => {
    const user = userEvent.setup();
    const id = setConversation([
      fakeAgentMessage({
        role: "action",
        action: {
          ...SAMPLE_EMAIL_ACTION,
          to: ["evil@attacker.test"],
          unfamiliar: ["evil@attacker.test"],
        },
        actionStatus: "pending",
      }),
    ]);
    await renderApp(`/app/ai?session=${id}`);
    const preview = await card("Email to send");
    expect(within(preview).getByText("(new to you)")).toBeTruthy();
    await user.click(within(preview).getByRole("button", { name: "Approve…" }));
    expect(
      within(await screen.findByRole("alertdialog")).getByText(
        /never exchanged mail with evil@attacker\.test/,
      ),
    ).toBeTruthy();
  });

  it("shows an event with its time and guests, and cancels it", async () => {
    const user = userEvent.setup();
    const id = setConversation([
      fakeAgentMessage({ role: "action", action: SAMPLE_EVENT_ACTION, actionStatus: "pending" }),
    ]);
    await renderApp(`/app/ai?session=${id}`);
    const preview = await card("Event to add");
    expect(within(preview).getByText("Call with Sam")).toBeTruthy();
    expect(within(preview).getByText(/10:00/)).toBeTruthy();
    expect(within(preview).getByText("A Google Meet link is added")).toBeTruthy();
    await user.click(within(preview).getByRole("button", { name: "Cancel" }));
    expect(api.aiDeny).toHaveBeenCalled();
    expect(await within(preview).findByText("Cancelled")).toBeTruthy();
    expect(await screen.findByText("Cancelled. Nothing was sent.")).toBeTruthy();
  });

  it("shows an app action exactly as it will run, without Edit, and approves it (Phase 6)", async () => {
    const user = userEvent.setup();
    const id = setConversation([
      fakeAgentMessage({ role: "action", action: SAMPLE_APP_ACTION, actionStatus: "pending" }),
    ]);
    await renderApp(`/app/ai?session=${id}`);
    const preview = await card("Message to post in Slack");
    expect(within(preview).getByText("#general")).toBeTruthy();
    expect(within(preview).getByText("Standup moves to 10:30 today.")).toBeTruthy();
    expect(within(preview).queryByRole("button", { name: "Edit" })).toBeNull();
    await user.click(within(preview).getByRole("button", { name: "Approve…" }));
    const dialog = await screen.findByRole("alertdialog", {
      name: "Post this message in Slack?",
    });
    expect(api.aiApprove).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Post" }));
    await waitFor(() => expect(api.aiApprove).toHaveBeenCalled());
    expect(await within(preview).findByText("Done")).toBeTruthy();
  });

  it("edits an email before approving", async () => {
    const user = userEvent.setup();
    const id = setConversation([
      fakeAgentMessage({ role: "action", action: SAMPLE_EMAIL_ACTION, actionStatus: "pending" }),
    ]);
    await renderApp(`/app/ai?session=${id}`);
    const preview = await card("Email to send");
    await user.click(within(preview).getByRole("button", { name: "Edit" }));
    const subject = within(preview).getByLabelText<HTMLInputElement>("Subject");
    await user.clear(subject);
    await user.type(subject, "Agenda (short)");
    await user.click(within(preview).getByRole("button", { name: "Save changes" }));
    expect(api.aiEdit).toHaveBeenCalledWith({
      messageId: expect.any(String),
      email: {
        to: ["sam@example.com"],
        cc: [],
        subject: "Agenda (short)",
        body: "Hi Sam,\n1. Budget\n2. Hiring",
      },
    });
    expect(await within(preview).findByText("Agenda (short)")).toBeTruthy();
  });

  it("says plainly when an approved action didn't go through", async () => {
    const id = setConversation([
      fakeAgentMessage({
        role: "action",
        action: SAMPLE_EMAIL_ACTION,
        actionStatus: "failed",
        error: "Gmail didn't confirm the send.",
      }),
    ]);
    await renderApp(`/app/ai?session=${id}`);
    const preview = await card("Email to send");
    expect(within(preview).getByRole("alert").textContent).toContain(
      "Gmail didn't confirm the send.",
    );
    expect(within(preview).getByText("Didn't go through")).toBeTruthy();
  });
});

describe("history and conversations", () => {
  it("lists conversations and what the assistant did, with a way to full history", async () => {
    setConversation(
      [fakeAgentMessage({ role: "action", action: SAMPLE_EMAIL_ACTION, actionStatus: "pending" })],
      "5e551000-0000-4000-8000-000000000002",
      "Email Sam",
    );
    api.aiRecentActions.mockResolvedValue({
      items: [
        {
          id: "8f1d6c2e-0000-4000-8000-0000000000f1",
          summary: "Sent “Agenda” to sam@example.com (approved in the assistant)",
          createdAt: new Date().toISOString(),
          sessionId: null,
        },
      ],
    });
    await renderApp("/app/ai");
    const panel = await screen.findByRole("complementary", { name: "Assistant history" });
    expect(await within(panel).findByText("Email Sam")).toBeTruthy();
    expect(within(panel).getByText(/1 waiting for you/)).toBeTruthy();
    expect(await within(panel).findByText(/Sent “Agenda”/)).toBeTruthy();
    expect(
      within(panel).getByRole("link", { name: "View full history" }).getAttribute("href"),
    ).toBe("/app/history");
    expect(
      within(panel)
        .getByRole("link", { name: /Email Sam/ })
        .getAttribute("href"),
    ).toBe("/app/ai?session=5e551000-0000-4000-8000-000000000002");
  });

  it("deletes a conversation after asking", async () => {
    const user = userEvent.setup();
    const id = setConversation([fakeAgentMessage({ role: "user", content: "Hi" })]);
    await renderApp(`/app/ai?session=${id}`);
    await user.click(await screen.findByRole("button", { name: "Delete this conversation" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Delete this conversation?" });
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(api.aiDeleteSession).toHaveBeenCalledWith({ id });
    expect(await screen.findByText("Conversation deleted.")).toBeTruthy();
  });

  it("says so when a conversation can't be found", async () => {
    await renderApp("/app/ai?session=5e551000-0000-4000-8000-0000000000ff");
    expect((await screen.findByRole("alert")).textContent).toContain("Not found.");
  });
});
