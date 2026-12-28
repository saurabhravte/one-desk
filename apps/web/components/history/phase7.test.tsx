/**
 * Phase 7 pages: History (chart as text, filters, Undo behind a confirm), feature
 * requests (instant add, one vote, admin status), Settings (saves, time zone, delete
 * account), billing (Checkout → "activating", Cancel Pro) and the keyboard (?, g i, ⌘K,
 * ⌘J, z, switched off).
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notify } from "~/lib/notify";
import { api, fakeBilling, fakeHistoryItem, phase7, renderApp, resetApi } from "~/router/testing";

vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);
vi.mock("@clerk/nextjs", async () => (await import("~/router/test-api")).clerkMock);

beforeEach(() => resetApi());
afterEach(() => {
  delete (window as { Razorpay?: unknown }).Razorpay;
});

describe("History", () => {
  it("shows the chart as text, filters by kind, and undoes after confirming", async () => {
    phase7.history = [
      fakeHistoryItem({ summary: "Archived 2 conversations" }),
      fakeHistoryItem({
        action: "event_created",
        category: "calendar",
        source: "ai",
        summary: "Created “Call”",
        canUndo: false,
        details: [],
        agentSessionId: "5e551000-0000-4000-8000-000000000001",
      }),
    ];
    const user = userEvent.setup();
    const logged: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      logged.push(
        args.map((a) => (a instanceof Error ? (a.stack ?? a.message) : String(a))).join(" "),
      );
    });
    await renderApp("/app/history");
    // On failure, say what the page showed instead (the DOM dump is cut off before it).
    // The separator is matched loosely, in case an editor re-encoded "·".
    await waitFor(() => {
      const main = document.querySelector("main") ?? document.body;
      const lines = [...main.querySelectorAll("p")].map((p) => p.textContent?.trim() ?? "");
      if (!lines.some((line) => /^You did 4 .{1,3} the assistant did 2$/.test(line))) {
        const card = document.querySelector("section[aria-labelledby]");
        throw new Error(
          [
            "The History page never showed its activity line.",
            `Activity card: ${card ? (card.querySelector('[data-slot="skeleton"], .animate-pulse') ? "still loading" : "loaded") : "missing"}`,
            `It said: ${(main.textContent ?? "").slice(0, 1500)}`,
            `Errors logged: ${logged.length ? logged.join("\n---\n").slice(0, 3000) : "none"}`,
          ].join("\n"),
        );
      }
    });
    spy.mockRestore();
    const table = screen.getByRole("table", { name: "Actions per day" });
    expect(within(table).getByRole("rowheader", { name: "2026-12-25" })).toBeTruthy();

    const entry = (await screen.findByText("Archived 2 conversations")).closest("li")!;
    await user.click(within(entry).getByRole("button", { name: "Details" }));
    expect(within(entry).getByText("Conversations")).toBeTruthy();
    const event = screen.getByText("Created “Call”").closest("li")!;
    expect(within(event).queryByRole("button", { name: "Undo" })).toBeNull();
    expect(within(event).getByText("Assistant")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Calendar" }));
    await waitFor(() =>
      expect(api.historyList).toHaveBeenLastCalledWith(
        expect.objectContaining({ categories: ["calendar"] }),
      ),
    );
    await user.click(screen.getByRole("button", { name: "Clear filters" }));

    const again = (await screen.findByText("Archived 2 conversations")).closest("li")!;
    await user.click(within(again).getByRole("button", { name: "Undo" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Undo this?" });
    expect(api.historyUndo).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(api.historyUndo).toHaveBeenCalledWith({ id: phase7.history[0]!.id }),
    );
    expect(await screen.findByText("Undone: Archived 2 conversations")).toBeTruthy();
    expect(await screen.findByText("Undone")).toBeTruthy();
  });
});

describe("History chart states", () => {
  it("says so when nothing happened in the range", async () => {
    api.historyStats.mockResolvedValue({
      timeZone: "Asia/Kolkata",
      days: [{ date: "2026-12-25", mail: 0, calendar: 0, assistant: 0, apps: 0, account: 0 }],
      totals: { you: 0, assistant: 0 },
    });
    await renderApp("/app/history");
    expect(await screen.findByText("Nothing happened in the last 30 days.")).toBeTruthy();
  });

  it("shows the error with Try again when the numbers can't load", async () => {
    api.historyStats.mockRejectedValue(new Error("down"));
    await renderApp("/app/history");
    const section = (await screen.findByRole("heading", { name: "Activity" })).closest("section");
    if (!section) throw new Error("Activity card missing");
    await waitFor(() => expect(within(section).getByRole("alert")).toBeTruthy(), {
      timeout: 15_000,
    });
    expect(within(section).getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("Feature requests", () => {
  it("adds a request at once, votes once, and lets admins change status", async () => {
    phase7.requests = [
      {
        id: "8f1d6c2e-0000-4000-8000-000000000801",
        title: "Dark mode",
        details: "",
        type: "feature",
        status: "open",
        votes: 2,
        author: "Sam K.",
        mine: false,
        voted: false,
        createdAt: "2026-12-20T10:00:00.000Z",
      },
    ];
    const user = userEvent.setup();
    await renderApp("/app/requests");
    const vote = await screen.findByRole("button", { name: /Vote for Dark mode\. 2 votes/ });
    await user.click(vote);
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: /Remove your vote for Dark mode\. 3 votes/ })
          .getAttribute("aria-pressed"),
      ).toBe("true"),
    );
    expect(screen.queryByRole("combobox", { name: "Status of Dark mode" })).toBeNull();

    await user.type(screen.getByLabelText("Title"), "Offline mode");
    await user.click(screen.getByRole("button", { name: "Send request" }));
    expect(await screen.findByRole("listitem", { name: "Offline mode" })).toBeTruthy();
    expect(await screen.findByText("Thanks! Your request is in.")).toBeTruthy();
    expect(api.requestsCreate).toHaveBeenCalledWith({
      title: "Offline mode",
      details: "",
      type: "feature",
    });
  });

  it("shows admins a status menu", async () => {
    api.me.mockResolvedValue({
      sessionId: "sess_1",
      user: {
        id: "8f1d6c2e-0000-4000-8000-0000000000aa",
        email: "admin@example.com",
        firstName: "Ada",
        lastName: null,
        imageUrl: null,
        plan: "free",
        role: "admin",
      },
    } as never);
    phase7.requests = [
      {
        id: "8f1d6c2e-0000-4000-8000-000000000801",
        title: "Dark mode",
        details: "",
        type: "feature",
        status: "open",
        votes: 0,
        author: "Sam K.",
        mine: false,
        voted: false,
        createdAt: "2026-12-20T10:00:00.000Z",
      },
    ];
    await renderApp("/app/requests");
    expect(await screen.findByRole("combobox", { name: "Status of Dark mode" })).toBeTruthy();
  });
});

describe("Settings", () => {
  it("saves a change at once and picks a time zone by hand", async () => {
    const user = userEvent.setup();
    await renderApp("/app/settings");
    await user.click(await screen.findByRole("radio", { name: "Dark" }));
    await waitFor(() => expect(api.settingsUpdate).toHaveBeenCalledWith({ theme: "dark" }));
    expect(await screen.findByText("Theme saved.")).toBeTruthy();

    const zone = screen.getByLabelText<HTMLSelectElement>("Your time zone");
    expect(zone.disabled).toBe(true);
    await user.click(screen.getByRole("switch", { name: "Set automatically" }));
    await waitFor(() => expect(api.settingsUpdate).toHaveBeenCalledWith({ timeZoneAuto: false }));
    await waitFor(() => expect(zone.disabled).toBe(false));
    fireEvent.change(zone, { target: { value: "Europe/Paris" } });
    await waitFor(() =>
      expect(api.settingsUpdate).toHaveBeenLastCalledWith({ timeZone: "Europe/Paris" }),
    );
  });

  it("deletes the account only after the phrase is typed", async () => {
    const user = userEvent.setup();
    await renderApp("/app/settings");
    await user.click(await screen.findByRole("button", { name: "Delete account…" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Delete your account?" });
    const confirm = within(dialog).getByRole("button", { name: "Delete account" });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    await user.type(within(dialog).getByRole("textbox"), "Delete my account");
    await user.click(confirm);
    await waitFor(() =>
      expect(api.deleteAccount).toHaveBeenCalledWith({ confirmation: "Delete my account" }),
    );
    await waitFor(() => expect(api.signOut).toHaveBeenCalledWith({ redirectUrl: "/" }));
  });
});

describe("Billing", () => {
  it("says when upgrading isn't set up", async () => {
    phase7.billing = fakeBilling({ configured: false });
    await renderApp("/app/settings/billing");
    expect(await screen.findByText("Upgrading isn't set up yet")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Upgrade to Pro" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("opens Checkout, then waits for Razorpay's confirmation", async () => {
    const opened: { options?: { handler: (r: object) => void; subscription_id: string } } = {};
    (window as unknown as { Razorpay: unknown }).Razorpay = class {
      constructor(options: never) {
        opened.options = options;
      }
      open() {}
    };
    const user = userEvent.setup();
    await renderApp("/app/settings/billing");
    expect(await screen.findByText("₹499 a month")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Upgrade to Pro" }));
    await waitFor(() => expect(opened.options?.subscription_id).toBe("sub_TEST1"));
    await act(async () =>
      opened.options!.handler({
        razorpay_payment_id: "pay_P1",
        razorpay_subscription_id: "sub_OTHER",
        razorpay_signature: "a".repeat(64),
      }),
    );
    // Our own subscription id is sent, never the one Checkout hands back.
    expect(api.billingConfirm).toHaveBeenCalledWith({
      paymentId: "pay_P1",
      subscriptionId: "sub_TEST1",
      signature: "a".repeat(64),
    });
    expect(await screen.findByText("Activating Pro…")).toBeTruthy();
  });

  it("cancels Pro after confirming", async () => {
    phase7.billing = fakeBilling({
      plan: "pro",
      subscription: {
        status: "active",
        currentPeriodEnd: "2027-01-25T00:00:00.000Z",
        cancelAtPeriodEnd: false,
      },
      payments: [
        {
          id: "8f1d6c2e-0000-4000-8000-000000000601",
          amount: 49900,
          currency: "INR",
          status: "captured",
          paidAt: "2026-12-25T10:00:00.000Z",
        },
      ],
    });
    const user = userEvent.setup();
    await renderApp("/app/settings/billing");
    expect(await screen.findByText("Paid")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancel Pro…" }));
    await user.click(await screen.findByRole("button", { name: "Cancel Pro" }));
    await waitFor(() => expect(api.billingCancel).toHaveBeenCalled());
  });
});

describe("keyboard shortcuts", () => {
  it("opens help with ?, goes places with g then a key, and ⌘K / ⌘J from anywhere", async () => {
    const user = userEvent.setup();
    const { router } = await renderApp("/app");
    await user.keyboard("?");
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.keyboard("gh");
    await waitFor(() => expect(router.state.location.pathname).toBe("/history"));

    await user.keyboard("{Control>}k{/Control}");
    const palette = await screen.findByRole("dialog", { name: "Command palette" });
    await user.type(within(palette).getByRole("combobox"), "Requests");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/requests"));

    await user.keyboard("{Control>}j{/Control}");
    const overview = await screen.findByRole("dialog", { name: "Overview" });
    expect(await within(overview).findByText("Nothing waiting for you.")).toBeTruthy();
    await user.type(within(overview).getByLabelText("Search mail and meetings"), "budget");
    await waitFor(() =>
      expect(api.dashboardOverview).toHaveBeenLastCalledWith({ query: "budget" }),
    );
  });

  it("z runs the newest Undo, and single keys stop when switched off", async () => {
    const undone = vi.fn();
    const user = userEvent.setup();
    await renderApp("/app");
    await act(async () => {
      notify.undo("Archived.", undone);
    });
    await user.keyboard("z");
    expect(undone).toHaveBeenCalledTimes(1);

    phase7.settings = { ...phase7.settings, shortcutsEnabled: false };
    const { router } = await renderApp("/app");
    await user.keyboard("gi");
    await new Promise((r) => setTimeout(r, 50));
    expect(router.state.location.pathname).toBe("/");
  });
});
