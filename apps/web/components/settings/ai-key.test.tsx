/**
 * Your AI key (T5.3, DESIGN §5.1 reference A): providers come from the API, Save waits
 * for a passing Check, the key is cleared after saving and only its last four show,
 * plain errors, Pro-only providers are locked, models come from the allowlist, and
 * removing asks first.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ai, api, fakeAiProviders, renderApp, resetApi } from "~/router/testing";

vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);
vi.mock("@clerk/nextjs", async () => (await import("~/router/test-api")).clerkMock);

const KEY = "sk-proj-abcdefghijklmnop1234WXYZ";

/** What the tRPC client throws for an expected error (message from the server). */
function apiError(message: string, httpStatus = 400) {
  return Object.assign(new Error(message), { name: "TRPCClientError", data: { httpStatus } });
}

beforeEach(() => resetApi());

const keyInput = () => screen.getByLabelText<HTMLInputElement>("API key");
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

describe("the Your AI key page", () => {
  it("shows each provider from the API, with its console and key prefix", async () => {
    await renderApp("/app/settings/ai-key");
    expect(await screen.findByRole("heading", { level: 1, name: "Your AI key" })).toBeTruthy();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "OpenAI",
      "Google Gemini",
      "Anthropic (Claude)",
    ]);
    expect(screen.getByRole("tab", { name: "OpenAI" }).getAttribute("aria-selected")).toBe("true");
    const link = screen.getByRole("link", { name: "platform.openai.com" });
    expect(link.getAttribute("href")).toBe("https://platform.openai.com/api-keys");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.getByText(/Starts with sk-$/)).toBeTruthy();
    expect(
      screen.getByText("Your key is stored encrypted. You pay your provider for what you use."),
    ).toBeTruthy();
    expect(
      screen.getByText("Add your own key, or upgrade to Pro, to use the assistant."),
    ).toBeTruthy();
    expect(keyInput().type).toBe("password");
  });

  it("keeps Save off until the key passes Check, then saves and clears the input", async () => {
    const user = userEvent.setup();
    await renderApp("/app/settings/ai-key");
    await screen.findByRole("heading", { level: 1, name: "Your AI key" });
    expect(button("Save").disabled).toBe(true);
    expect(button("Check key").disabled).toBe(true);

    await user.type(keyInput(), `  ${KEY} `);
    expect(button("Save").disabled).toBe(true);
    await user.click(button("Check key"));
    expect(api.aiCheckKey).toHaveBeenCalledWith({ provider: "openai", key: KEY });
    await screen.findByRole("button", { name: "Key works" });
    expect(button("Save").disabled).toBe(false);

    // Changing the key needs a new check.
    await user.type(keyInput(), "x");
    expect(button("Save").disabled).toBe(true);
    // …unless it's back to the key that passed.
    await user.type(keyInput(), "{Backspace}");
    expect(button("Key works")).toBeTruthy();
    await user.click(button("Save"));

    expect(api.aiSaveKey).toHaveBeenCalledWith({ provider: "openai", key: KEY });
    expect(await screen.findByText("OpenAI key saved (•••• WXYZ).")).toBeTruthy();
    const saved = await screen.findByRole("region", { name: "Your OpenAI key" });
    expect(within(saved).getByLabelText("Key ending WXYZ").textContent).toBe("•••• WXYZ");
    expect(within(saved).getByText(/^Added .*2026/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Replace with a new key").value).toBe("");
    expect(document.body.textContent).not.toContain(KEY);
    expect(await screen.findByText("OneDesk is using your OpenAI key (gpt-6-luna).")).toBeTruthy();
  });

  it("says plainly what's wrong with a key, and doesn't let it be saved", async () => {
    const user = userEvent.setup();
    api.aiCheckKey.mockRejectedValue(apiError("That key didn't work. Check you copied all of it."));
    await renderApp("/app/settings/ai-key");
    await screen.findByRole("heading", { level: 1, name: "Your AI key" });
    await user.type(keyInput(), KEY);
    await user.click(button("Check key"));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "That key didn't work. Check you copied all of it.",
    );
    expect(keyInput().getAttribute("aria-invalid")).toBe("true");
    expect(button("Save").disabled).toBe(true);
    // Typing again clears the message.
    await user.type(keyInput(), "x");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("locks Gemini and Claude on Free, with a way to upgrade", async () => {
    const user = userEvent.setup();
    await renderApp("/app/settings/ai-key");
    await user.click(await screen.findByRole("tab", { name: "Google Gemini" }));
    expect(await screen.findByText("Available on Pro")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Upgrade" }).getAttribute("href")).toBe(
      "/app/settings/billing",
    );
    expect(screen.queryByLabelText("API key")).toBeNull();
  });

  it("lets Pro add a Claude key, with Claude's own prefix", async () => {
    const user = userEvent.setup();
    ai.state = fakeAiProviders({}, "pro");
    await renderApp("/app/settings/ai-key");
    await user.click(await screen.findByRole("tab", { name: "Anthropic (Claude)" }));
    expect(await screen.findByText(/Starts with sk-ant-$/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "console.anthropic.com" })).toBeTruthy();
    expect(screen.queryByText("Available on Pro")).toBeNull();
  });

  it("changes the model within the allowed list", async () => {
    const user = userEvent.setup();
    ai.state = fakeAiProviders({
      openai: {
        last4: "WXYZ",
        model: "gpt-6-luna",
        createdAt: "2026-12-20T10:00:00.000Z",
        lastUsedAt: null,
      },
    });
    await renderApp("/app/settings/ai-key");
    const saved = await screen.findByRole("region", { name: "Your OpenAI key" });
    const radios = within(saved).getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    await user.click(within(saved).getByLabelText(/GPT-6 Sol/));
    expect(api.aiSetModel).toHaveBeenCalledWith({ provider: "openai", model: "gpt-6-sol" });
    await waitFor(() =>
      expect(within(saved).getAllByRole("radio")[1]?.getAttribute("aria-checked")).toBe("true"),
    );
  });

  it("asks before removing a key, then removes it", async () => {
    const user = userEvent.setup();
    ai.state = fakeAiProviders({
      openai: {
        last4: "WXYZ",
        model: "gpt-6-luna",
        createdAt: "2026-12-20T10:00:00.000Z",
        lastUsedAt: null,
      },
    });
    await renderApp("/app/settings/ai-key");
    const saved = await screen.findByRole("region", { name: "Your OpenAI key" });
    await user.click(within(saved).getByRole("button", { name: "Remove key" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Remove your OpenAI key?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(api.aiRemoveKey).not.toHaveBeenCalled();

    await user.click(within(saved).getByRole("button", { name: "Remove key" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove key" }),
    );
    expect(api.aiRemoveKey).toHaveBeenCalledWith({ provider: "openai" });
    expect(await screen.findByText("OpenAI key removed.")).toBeTruthy();
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Your OpenAI key" })).toBeNull(),
    );
    expect(screen.getByLabelText("API key")).toBeTruthy();
  });
});
