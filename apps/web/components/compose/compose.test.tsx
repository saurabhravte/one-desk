/**
 * Writing mail in the browser (T3.2, T3.3, T3.6; PRD FR-G1, FR-G6; DESIGN §5 Compose):
 * recipients as chips, a preview before every send, Undo that brings the draft back,
 * autosave to Gmail drafts, attachments, reply/forward under the conversation, discard,
 * the drafts page and new labels.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  api,
  fakeComposeState,
  fakeConversation,
  mail,
  renderApp,
  resetApi,
  setMailbox,
} from "~/router/testing";
import { uploadAttachment } from "~/lib/upload";
import { AUTOSAVE_MS } from "./compose-form";

vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);
vi.mock("@clerk/nextjs", async () => (await import("~/router/test-api")).clerkMock);
vi.mock("~/lib/upload", async (original) => ({
  ...(await original<typeof import("~/lib/upload")>()),
  uploadAttachment: vi.fn(async (file: File) => ({
    id: "0b3f8a5e-0000-4000-8000-0000000000f1",
    filename: file.name,
    mimeType: file.type,
    size: file.size,
  })),
}));

Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => undefined;
Element.prototype.scrollIntoView ??= () => undefined;

/** An error as the tRPC client raises it, with the server's plain message. */
function clientError(message: string, httpStatus = 400) {
  return Object.assign(new Error(message), { name: "TRPCClientError", data: { httpStatus } });
}

beforeEach(() => {
  resetApi();
  vi.mocked(uploadAttachment).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

async function typeRecipient(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  text: string,
) {
  await user.type(screen.getByLabelText(label), `${text}{Enter}`);
}

describe("a new message", () => {
  it("turns addresses into chips and explains one that isn't", async () => {
    const user = userEvent.setup();
    await renderApp("/app/compose");
    expect(await screen.findByRole("heading", { level: 1, name: "New message" })).toBeTruthy();
    await typeRecipient(user, "To", "Asha Rao <asha@example.com>");
    const chips = screen.getByRole("list", { name: "To recipients" });
    expect(within(chips).getByText("Asha Rao")).toBeTruthy();
    await typeRecipient(user, "To", "not-an-address");
    expect(screen.getByRole("alert").textContent).toBe("“not-an-address” isn't an email address.");
    // Pasting a list adds them all; Backspace on an empty field removes the last chip.
    await user.clear(screen.getByLabelText("To"));
    await user.click(screen.getByLabelText("To"));
    await user.paste("karan@example.com, Meera <meera@example.com>");
    expect(within(chips).getAllByRole("listitem")).toHaveLength(3);
    await user.keyboard("{Backspace}");
    expect(within(chips).queryByText("Meera")).toBeNull();
    await user.click(within(chips).getByRole("button", { name: "Remove Asha Rao" }));
    expect(within(chips).getAllByRole("listitem")).toHaveLength(1);
  });

  it("previews the whole message, then sends with Undo that brings it back", async () => {
    const user = userEvent.setup();
    const { router } = await renderApp("/app/compose");
    await screen.findByRole("heading", { level: 1, name: "New message" });

    await user.click(screen.getByRole("button", { name: /Preview & send/ }));
    expect(screen.getByRole("alert").textContent).toBe("Add at least one person to send this to.");

    await typeRecipient(user, "To", "asha@example.com");
    await user.click(screen.getByRole("button", { name: "Add Cc" }));
    await typeRecipient(user, "Cc", "karan@example.com");
    await user.type(screen.getByLabelText("Subject"), "Q1 budget");
    await user.type(screen.getByLabelText("Message"), "Looks good.");
    await user.click(screen.getByRole("button", { name: /Preview & send/ }));

    expect(screen.getByRole("heading", { level: 1, name: "Check before sending" })).toBeTruthy();
    const preview = screen.getByLabelText("Message preview");
    expect(within(preview).getByText("asha@example.com")).toBeTruthy();
    expect(within(preview).getByText("karan@example.com")).toBeTruthy();
    expect(within(preview).getByText("Q1 budget")).toBeTruthy();
    expect(within(preview).getByText("Looks good.")).toBeTruthy();
    expect(api.send).not.toHaveBeenCalled(); // nothing goes without the second click

    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(api.send).toHaveBeenCalledTimes(1));
    expect(api.send.mock.calls[0]![0]).toMatchObject({
      mode: "new",
      to: [{ email: "asha@example.com", name: "" }],
      cc: [{ email: "karan@example.com", name: "" }],
      subject: "Q1 budget",
      body: "Looks good.",
      attachmentIds: [],
    });
    await waitFor(() => expect(router.state.location.pathname).toBe("/inbox"));
    expect(await screen.findByText("Sending…")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(api.cancelSend).toHaveBeenCalledWith({
        actionId: "6a1f0c2e-0000-4000-8000-0000000000ac",
      }),
    );
    expect(await screen.findByText("Not sent. Your message is back in the editor.")).toBeTruthy();
    await waitFor(() => expect(router.state.location.pathname).toBe("/compose"));
    expect(router.state.location.search).toMatchObject({ draft: "r-draft-1" });
    await waitFor(() => expect(api.openDraft).toHaveBeenCalledWith({ draftId: "r-draft-1" }));
  });

  it("says when Undo was too late", async () => {
    api.cancelSend.mockRejectedValueOnce(
      clientError("Too late to undo. It's already on its way.", 409),
    );
    const user = userEvent.setup();
    await renderApp("/app/compose");
    await typeRecipient(user, "To", "asha@example.com");
    await user.click(screen.getByRole("button", { name: /Preview & send/ }));
    await user.click(screen.getByRole("button", { name: "Send" }));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Too late to undo. It's already on its way.")).toBeTruthy();
  });

  it("keeps the message open and explains when sending fails", async () => {
    api.send.mockRejectedValueOnce(clientError("Gmail isn't connected. Connect Gmail first.", 412));
    const user = userEvent.setup();
    await renderApp("/app/compose");
    await typeRecipient(user, "To", "asha@example.com");
    await user.click(screen.getByRole("button", { name: /Preview & send/ }));
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Gmail isn't connected. Connect Gmail first.",
    );
    expect(screen.getByRole("button", { name: /Preview & send/ })).toBeTruthy();
  });

  it("saves to Gmail drafts a moment after typing, and keeps using the same draft", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await renderApp("/app/compose");
    await user.type(await screen.findByLabelText("Subject"), "Plan");
    expect(api.saveDraft).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_MS + 50));
    await waitFor(() => expect(api.saveDraft).toHaveBeenCalledTimes(1));
    expect(api.saveDraft.mock.calls[0]![0]).toMatchObject({ subject: "Plan" });
    expect(await screen.findByText("Saved to drafts")).toBeTruthy();

    await user.type(screen.getByLabelText("Message"), "Hi");
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_MS + 50));
    await waitFor(() => expect(api.saveDraft).toHaveBeenCalledTimes(2));
    expect(api.saveDraft.mock.calls[1]![0]).toMatchObject({
      draftId: "r-draft-1",
      subject: "Plan",
      body: "Hi",
    });
  });

  it("discards a saved draft only after asking", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { router } = await renderApp("/app/compose");
    await user.type(await screen.findByLabelText("Subject"), "Never mind");
    await act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_MS + 50));
    await waitFor(() => expect(api.saveDraft).toHaveBeenCalled());

    await user.click(screen.getByRole("button", { name: "Discard draft" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Keep it" }));
    expect(api.discardDraft).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Discard draft" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Discard" }),
    );
    await waitFor(() =>
      expect(api.discardDraft).toHaveBeenCalledWith({ draftId: "r-draft-1", attachmentIds: [] }),
    );
    expect(await screen.findByText("Draft discarded.")).toBeTruthy();
    await waitFor(() => expect(router.state.location.pathname).toBe("/inbox"));
  });
});

describe("attachments", () => {
  it("uploads files, shows them, and removes one on request", async () => {
    const user = userEvent.setup();
    await renderApp("/app/compose");
    await screen.findByRole("heading", { level: 1, name: "New message" });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    await user.upload(input, new File(["a,b\n1,2"], "budget.csv", { type: "text/csv" }));
    const list = await screen.findByRole("list", { name: "Attachments" });
    expect(within(list).getByText("budget.csv")).toBeTruthy();
    expect(within(list).getByText("7 B")).toBeTruthy();
    expect(uploadAttachment).toHaveBeenCalledTimes(1);

    await user.click(within(list).getByRole("button", { name: "Remove budget.csv" }));
    expect(screen.queryByText("budget.csv")).toBeNull();
    await waitFor(() =>
      expect(api.removeUploads).toHaveBeenCalledWith({
        ids: ["0b3f8a5e-0000-4000-8000-0000000000f1"],
      }),
    );
  });

  it("refuses a file that would go over 10 MB, before uploading it", async () => {
    await renderApp("/app/compose");
    await screen.findByRole("heading", { level: 1, name: "New message" });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const big = new File(["x"], "video.mov", { type: "video/quicktime" });
    Object.defineProperty(big, "size", { value: 11 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [big] } });
    expect(
      await screen.findByText("“video.mov” won't fit: attachments can add up to 10 MB per email."),
    ).toBeTruthy();
    expect(uploadAttachment).not.toHaveBeenCalled();
  });

  it("says why an upload failed", async () => {
    vi.mocked(uploadAttachment).mockRejectedValueOnce(new Error("“a.txt” is over 10 MB."));
    const user = userEvent.setup();
    await renderApp("/app/compose");
    await screen.findByRole("heading", { level: 1, name: "New message" });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    await user.upload(input, new File(["x"], "a.txt", { type: "text/plain" }));
    expect(await screen.findByText("“a.txt” is over 10 MB.")).toBeTruthy();
  });
});

describe("answering a conversation", () => {
  function budget() {
    setMailbox([
      fakeConversation({ threadId: "t_budget", subject: "Budget for March", fromName: "Asha Rao" }),
    ]);
    return mail.conversations[0]!.id;
  }

  it("replies under the conversation, prefilled and threaded, and sends it", async () => {
    const messageId = budget();
    const user = userEvent.setup();
    await renderApp("/app/inbox/t_budget");
    const answer = await screen.findByRole("group", { name: "Answer" });
    expect(within(answer).queryByRole("button", { name: /Reply all/ })).toBeNull(); // one recipient
    await user.click(within(answer).getByRole("button", { name: /Reply/ }));

    expect(await screen.findByRole("heading", { level: 2, name: "Reply" })).toBeTruthy();
    expect(api.composeContext).toHaveBeenCalledWith({ mode: "reply", messageId });
    expect(
      within(screen.getByRole("list", { name: "To recipients" })).getByText("Asha Rao"),
    ).toBeTruthy();
    expect((screen.getByLabelText("Subject") as HTMLInputElement).value).toBe(
      "Re: Budget for March",
    );
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toContain(
      "> Full body",
    );

    await user.click(screen.getByRole("button", { name: /Preview & send/ }));
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(api.send).toHaveBeenCalled());
    expect(api.send.mock.calls[0]![0]).toMatchObject({
      mode: "reply",
      threading: { threadId: "t_budget", inReplyTo: "<m1@mail.test>" },
    });
    // The form closes and the conversation stays open.
    await waitFor(() =>
      expect(screen.queryByRole("heading", { level: 2, name: "Reply" })).toBeNull(),
    );
    expect(screen.getByRole("heading", { level: 1, name: "Budget for March" })).toBeTruthy();
  });

  it("offers Reply all when the message went to several people", async () => {
    budget();
    const thread = await api.gmailThread({ threadId: "t_budget" });
    mail.threads.set("t_budget", {
      ...thread,
      messages: thread.messages.map((m) => ({
        ...m,
        cc: [{ name: "Karan", email: "karan@example.com" }],
      })),
    });
    const user = userEvent.setup();
    await renderApp("/app/inbox/t_budget");
    await user.click(await screen.findByRole("button", { name: /Reply all/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "Reply all" })).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "Cc recipients" })).getByText("Karan"),
    ).toBeTruthy();
  });

  it("forwards with the attachments, and says what was left out", async () => {
    budget();
    const user = userEvent.setup();
    await renderApp("/app/inbox/t_budget");
    await user.click(await screen.findByRole("button", { name: /Forward/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "Forward" })).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "Attachments" })).getByText("budget.pdf"),
    ).toBeTruthy();
    expect(screen.getByText("Not included, over 10 MB in all: video.mov")).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "To recipients" })).queryAllByRole("listitem"),
    ).toEqual([]);
  });

  it("explains a reply that couldn't open", async () => {
    budget();
    api.composeContext.mockRejectedValueOnce(clientError("Connect Gmail first.", 412));
    const user = userEvent.setup();
    await renderApp("/app/inbox/t_budget");
    await user.click(
      within(await screen.findByRole("group", { name: "Answer" })).getByRole("button", {
        name: /Reply/,
      }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain("Connect Gmail first.");
  });
});

describe("drafts and labels", () => {
  it("lists drafts and opens one in the editor", async () => {
    api.drafts.mockResolvedValue({
      items: [
        {
          draftId: "r-77",
          subject: "Holiday plans",
          to: "Asha Rao",
          snippet: "Thinking about the 24th",
          updatedAt: new Date().toISOString(),
        },
      ],
    });
    api.openDraft.mockImplementation(async ({ draftId }) =>
      fakeComposeState({ draftId, mode: "new", threading: null, subject: "Holiday plans" }),
    );
    const user = userEvent.setup();
    const { router } = await renderApp("/app/drafts");
    const list = await screen.findByRole("list", { name: "Drafts" });
    await user.click(within(list).getByText("Holiday plans"));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ draft: "r-77" }));
    await waitFor(() =>
      expect((screen.getByLabelText("Subject") as HTMLInputElement).value).toBe("Holiday plans"),
    );
    expect(screen.getByText("Saved to drafts")).toBeTruthy();
  });

  it("says there are no drafts yet", async () => {
    await renderApp("/app/drafts");
    expect(
      await screen.findByText("No drafts. Anything you start writing is saved here."),
    ).toBeTruthy();
  });

  it("creates a label and puts it on the conversation", async () => {
    setMailbox([fakeConversation({ threadId: "t_budget", subject: "Budget for March" })]);
    const user = userEvent.setup();
    await renderApp("/app/inbox/t_budget");
    const bar = await screen.findByRole("toolbar", { name: "Conversation actions" });
    await user.click(within(bar).getByRole("button", { name: "Labels" }));
    await user.click(await screen.findByRole("menuitem", { name: /New label/ }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Label name"), "Receipts");
    await user.click(within(dialog).getByRole("button", { name: "Create and add" }));
    await waitFor(() => expect(api.createLabel).toHaveBeenCalledWith({ name: "Receipts" }));
    await waitFor(() =>
      expect(api.gmailAction).toHaveBeenCalledWith("setLabel", {
        threadIds: ["t_budget"],
        labelId: "Label_9",
        on: true,
      }),
    );
  });

  it("explains a label name that's taken", async () => {
    api.createLabel.mockRejectedValueOnce(
      clientError("You already have a label with that name.", 409),
    );
    setMailbox([fakeConversation({ threadId: "t_budget", subject: "Budget for March" })]);
    const user = userEvent.setup();
    await renderApp("/app/inbox/t_budget");
    const bar = await screen.findByRole("toolbar", { name: "Conversation actions" });
    await user.click(within(bar).getByRole("button", { name: "Labels" }));
    await user.click(await screen.findByRole("menuitem", { name: /New label/ }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Label name"), "Clients");
    await user.click(within(dialog).getByRole("button", { name: "Create and add" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "You already have a label with that name.",
    );
  });
});
