import { describe, expect, it } from "vitest";
import { formatAgo } from "./format";

describe("formatAgo", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  const before = (seconds: number) => new Date(now.getTime() - seconds * 1000).toISOString();
  it.each([
    [5, "just now"],
    [30, "30 sec ago"],
    [5 * 60, "5 min ago"],
    [3 * 3600, "3 hr ago"],
    [26 * 3600, "yesterday"],
    [4 * 86400, "4 days ago"],
  ])("%i s → %s", (seconds, text) => {
    expect(formatAgo(before(seconds), now)).toBe(text);
  });

  it("never says a future time is in the past", () => {
    expect(formatAgo(new Date(now.getTime() + 60_000).toISOString(), now)).toBe("just now");
  });
});