import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiWarmUp, resetApiWarmUpForTests, wakeApi } from "./api-warm-up";

describe("API warm-up", () => {
  beforeEach(() => resetApiWarmUpForTests());
  afterEach(() => vi.unstubAllGlobals());

  it("sends one anonymous request to the health check, without reading the answer", () => {
    const fetchSpy = vi.fn(() => Promise.resolve(new Response(null)));
    expect(wakeApi(fetchSpy)).toBe(true);
    expect(fetchSpy).toHaveBeenCalledWith("http://api.test/health", {
      mode: "no-cors",
      cache: "no-store",
      credentials: "omit",
    });
    // Once per page load, however many layouts ask.
    expect(wakeApi(fetchSpy)).toBe(false);
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("ignores a failed request", async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(wakeApi(fetchSpy)).toBe(true);
    await Promise.resolve();
  });

  it("runs when a page with it opens", () => {
    const fetchSpy = vi.fn(() => Promise.resolve(new Response(null)));
    vi.stubGlobal("fetch", fetchSpy);
    const { container } = render(<ApiWarmUp />);
    expect(container.innerHTML).toBe("");
    expect(fetchSpy).toHaveBeenCalledOnce();
  });
});
