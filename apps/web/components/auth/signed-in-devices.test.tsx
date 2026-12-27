/**
 * Settings → Where you're signed in (T1.22, PRD FR-A7): lists devices from
 * auth.sessions, signs other devices out only after a confirmation, and signs this
 * device out through Clerk.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TRPCClientError } from "@trpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, fakeSessions, renderApp, resetApi } from "~/router/testing";
import { deviceName } from "./signed-in-devices";

vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);
vi.mock("@clerk/nextjs", async () => (await import("~/router/test-api")).clerkMock);

beforeEach(() => {
  resetApi();
});

async function devices() {
  await renderApp("/app/settings");
  return screen.findByRole("list", { name: "Signed-in devices" });
}

describe("deviceName", () => {
  it.each([
    [{ browser: "Chrome", deviceType: "Windows" }, "Chrome on Windows"],
    [{ browser: "Safari", deviceType: null }, "Safari"],
    [{ browser: null, deviceType: null }, "Unknown browser"],
    [{ browser: " ", deviceType: " " }, "Unknown browser"],
  ])("%o → %s", (parts, name) => {
    expect(deviceName({ ...parts, isMobile: false, city: null, country: null })).toBe(name);
  });
});

describe("where you're signed in", () => {
  it("lists this device first, then the others with place and last activity", async () => {
    const list = await devices();
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain("Chrome on Windows");
    expect(rows[0]?.textContent).toContain("This device");
    expect(rows[0]?.textContent).toContain("Pune, IN · Active now");
    expect(rows[1]?.textContent).toContain("Mumbai, IN · Active 2 hr ago");
    expect(rows[2]?.textContent).toContain("Unknown browser");
    expect(rows[2]?.textContent).toContain("Active 3 days ago");
  });

  it("signs another device out only after confirming", async () => {
    const user = userEvent.setup();
    const list = await devices();
    await user.click(within(list).getByRole("button", { name: "Sign out Safari on iPhone" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Sign out Safari on iPhone?" });
    expect(api.revokeSession).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Sign out" }));
    await vi.waitFor(() => expect(api.revokeSession).toHaveBeenCalledWith({ sessionId: "sess_2" }));
    await vi.waitFor(() => expect(api.sessions).toHaveBeenCalledTimes(2)); // list refreshed
    expect(await screen.findByText("Device signed out.")).toBeTruthy();
  });

  it("does nothing when the confirmation is cancelled", async () => {
    const user = userEvent.setup();
    const list = await devices();
    await user.click(within(list).getByRole("button", { name: "Sign out Safari on iPhone" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(api.revokeSession).not.toHaveBeenCalled();
  });

  it("signs out every other device in one go", async () => {
    const user = userEvent.setup();
    await devices();
    await user.click(screen.getByRole("button", { name: "Sign out all other devices" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Sign out 2 other devices?" });
    await user.click(within(dialog).getByRole("button", { name: "Sign out others" }));
    await vi.waitFor(() => expect(api.revokeSession).toHaveBeenCalledTimes(2));
    expect(api.revokeSession.mock.calls.map(([input]) => input.sessionId)).toEqual([
      "sess_2",
      "sess_3",
    ]);
    expect(await screen.findByText("Other devices signed out.")).toBeTruthy();
  });

  it("hides 'all other devices' when there is at most one other", async () => {
    api.sessions.mockResolvedValue(fakeSessions().slice(0, 2));
    await devices();
    expect(screen.queryByRole("button", { name: "Sign out all other devices" })).toBeNull();
  });

  it("explains a rate limit in plain words", async () => {
    api.revokeSession.mockRejectedValue(
      Object.assign(new TRPCClientError("Too many"), { data: { httpStatus: 429 } }),
    );
    const user = userEvent.setup();
    const list = await devices();
    await user.click(within(list).getByRole("button", { name: "Sign out Safari on iPhone" }));
    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByText(/Too many sign-outs in a row/)).toBeTruthy();
  });

  it("signs this device out through Clerk", async () => {
    const user = userEvent.setup();
    const list = await devices();
    const here = within(list).getAllByRole("listitem")[0]!;
    await user.click(within(here).getByRole("button", { name: "Sign out" }));
    expect(api.signOut).toHaveBeenCalledWith({ redirectUrl: "/" });
    expect(api.revokeSession).not.toHaveBeenCalled();
  });

  it("offers a retry when the list doesn't load", async () => {
    api.sessions.mockRejectedValue(
      Object.assign(new TRPCClientError("boom"), { data: { httpStatus: 400 } }),
    );
    await renderApp("/app/settings");
    expect(
      await screen.findByText("We couldn't load your devices.", undefined, { timeout: 4000 }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});
