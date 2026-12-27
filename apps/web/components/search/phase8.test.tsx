/**
 * Phase 8 in the web app: live updates (refetch on the named topic, catch up when the
 * stream starts, start again when it ends), the Search page (plain words + filters,
 * which search found each result, links), and assistant replies shown as they're written.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ai,
  api,
  emitRealtime,
  endRealtime,
  fakeAiProviders,
  phase8,
  renderApp,
  resetApi,
} from "~/router/testing";

vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);
vi.mock("@clerk/nextjs", async () => (await import("~/router/test-api")).clerkMock);

beforeEach(() => resetApi());

describe("live updates", () => {
  it("catches up when the stream starts, and refetches only what changed", async () => {
    await renderApp("/app");
    await waitFor(() => expect(api.realtimeReconcile).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(phase8.listeners.size).toBe(1));
    await waitFor(() => expect(api.summary).toHaveBeenCalled());
    const summaryCalls = api.summary.mock.calls.length;
    const meCalls = api.me.mock.calls.length;

    act(() => emitRealtime("history"));
    await new Promise((r) => setTimeout(r, 50));
    expect(api.summary.mock.calls.length).toBe(summaryCalls);

    act(() => emitRealtime("mail"));
    await waitFor(() => expect(api.summary.mock.calls.length).toBe(summaryCalls + 1));
    expect(api.me.mock.calls.length).toBe(meCalls);

    act(() => emitRealtime("billing"));
    await waitFor(() => expect(api.me.mock.calls.length).toBeGreaterThan(meCalls));
  });

  it("starts again after the server ends the stream", async () => {
    await renderApp("/app");
    await waitFor(() => expect(phase8.listeners.size).toBe(1));
    act(() => endRealtime());
    await waitFor(() => expect(api.realtimeReconcile).toHaveBeenCalledTimes(2), {
      timeout: 4_000,
    });
    expect(phase8.listeners.size).toBe(1);
  });
});

describe("search", () => {
  const MAIL = {
    kind: "mail" as const,
    key: "mail:t1",
    id: "8f1d6c2e-0000-4000-8000-000000000101",
    threadId: "t1",
    subject: "Invoice for December",
    from: "Priya Shah <priya@example.com>",
    snippet: "Attached is the invoice",
    at: "2026-12-20T09:00:00.000Z",
    unread: true,
    sources: ["words" as const, "meaning" as const],
  };
  const EVENT = {
    kind: "event" as const,
    key: "event:e1",
    id: "8f1d6c2e-0000-4000-8000-000000000201",
    title: "Invoice review",
    location: "Room 4",
    startAt: "2026-12-29T00:00:00.000Z",
    endAt: "2026-12-30T00:00:00.000Z",
    allDay: true,
    sources: ["words" as const],
  };

  it("asks for words or a filter before searching", async () => {
    await renderApp("/app/search");
    expect(await screen.findByText("Type something to search for, or pick a filter.")).toBeTruthy();
    expect(api.searchQuery).not.toHaveBeenCalled();
  });

  it("searches the words in the address, shows how each result was found, and links it", async () => {
    api.searchQuery.mockImplementation(async () => ({
      results: [MAIL, EVENT],
      notes: ["Searching by meaning needs an OpenAI or Gemini key (or Pro)."],
      tookMs: 120,
    }));
    await renderApp("/app/search?q=invoice");
    expect(await screen.findByText("Invoice for December")).toBeTruthy();
    expect(api.searchQuery).toHaveBeenCalledWith(
      expect.objectContaining({ text: "invoice", scope: "all" }),
    );
    expect(screen.getByText("2 results · 0.12 s")).toBeTruthy();
    expect(screen.getByText(/needs an OpenAI or Gemini key/)).toBeTruthy();

    const mail = screen.getByRole("link", { name: /Invoice for December/ });
    expect(mail.getAttribute("href")).toBe("/app/inbox/t1");
    const found = within(mail).getByLabelText("Found by");
    expect(within(found).getByText("Words")).toBeTruthy();
    expect(within(found).getByText("Meaning")).toBeTruthy();
    // All-day events open on their own day, whatever the time zone.
    const event = screen.getByRole("link", { name: /Invoice review/ });
    expect(event.getAttribute("href")).toBe("/app/calendar?view=week&date=2026-12-29");
  });

  it("narrows by scope and filters, and catches dates the wrong way round", async () => {
    const user = userEvent.setup();
    await renderApp("/app/search?q=invoice");
    await screen.findByText("Nothing found.");

    await user.click(screen.getByRole("button", { name: "Mail" }));
    await user.click(screen.getByRole("checkbox", { name: "Has attachment" }));
    await user.type(screen.getByLabelText("From"), "priya@example.com");
    await waitFor(() =>
      expect(api.searchQuery).toHaveBeenLastCalledWith(
        expect.objectContaining({
          text: "invoice",
          scope: "mail",
          hasAttachment: true,
          from: "priya@example.com",
        }),
      ),
    );

    const calls = api.searchQuery.mock.calls.length;
    await user.type(screen.getByLabelText("From date"), "2026-12-20");
    await user.type(screen.getByLabelText("To date"), "2026-12-01");
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "The start date must be on or before the end date.",
    );
    expect(api.searchQuery.mock.calls.some((c) => c[0].after === "2026-12-20" && c[0].before)).toBe(
      false,
    );
    expect(api.searchQuery.mock.calls.length).toBeGreaterThanOrEqual(calls);

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByLabelText<HTMLInputElement>("From").value).toBe("");
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Has attachment" }).checked).toBe(
      false,
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("puts new words in the address when you press Enter", async () => {
    const user = userEvent.setup();
    const { router } = await renderApp("/app/search");
    const box = await screen.findByRole("searchbox", { name: "Search mail and events" });
    await user.type(box, "offsite{Enter}");
    await waitFor(() => expect(router.state.location.search).toEqual({ q: "offsite" }));
    await waitFor(() =>
      expect(api.searchQuery).toHaveBeenCalledWith(expect.objectContaining({ text: "offsite" })),
    );
  });
});

describe("assistant replies", () => {
  it("shows the reply while it's being written, then the finished message", async () => {
    let finish: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const send = api.aiSend.getMockImplementation()!;
    api.aiSend.mockImplementationOnce(async (input) => {
      await gate;
      return send(input);
    });
    phase8.streamChunks = ["Looking at ", "your day"];
    ai.state = fakeAiProviders({
      openai: {
        last4: "WXYZ",
        model: "gpt-6-luna",
        createdAt: "2026-12-20T10:00:00.000Z",
        lastUsedAt: null,
      },
    });
    const user = userEvent.setup();
    await renderApp("/app/ai");
    await screen.findByRole("heading", { name: "Ask in plain words" });
    await user.type(screen.getByLabelText("Message the assistant"), "Plan my day{Enter}");

    const log = await screen.findByRole("log", { name: "Conversation" });
    expect(await within(log).findByText("Looking at your day")).toBeTruthy();
    expect(within(log).getByText("(still writing)")).toBeTruthy();

    await act(async () => finish());
    // The page moves to the new conversation, so look the log up again.
    const after = await screen.findByRole("log", { name: "Conversation" });
    expect(await within(after).findByText("Sure.")).toBeTruthy();
    expect(screen.queryByText("(still writing)")).toBeNull();
  });
});
