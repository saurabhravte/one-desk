import { describe, expect, it } from "vitest";
import { formatAgo, formatBytes, formatMailTime } from "./format";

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

describe("formatMailTime", () => {
  const now = new Date("2026-12-14T10:00:00Z");
  it("shows the time today, the date this year, the year before that", () => {
    expect(formatMailTime("2026-12-14T08:05:00Z", now, "UTC", "en-GB")).toBe("8:05");
    expect(formatMailTime("2026-12-08T08:05:00Z", now, "UTC", "en-GB")).toBe("8 Dec");
    expect(formatMailTime("2025-12-08T08:05:00Z", now, "UTC", "en-GB")).toBe("8 Dec 2025");
  });

  it("decides 'today' in the given zone", () => {
    // 23:30 UTC on the 13th is already the 14th in Kolkata.
    expect(formatMailTime("2026-12-13T23:30:00Z", now, "Asia/Kolkata", "en-GB")).toBe("5:00");
  });
});

describe("formatBytes", () => {
  it.each([
    [512, "512 B"],
    [12_288, "12 KB"],
    [3_565_158, "3.4 MB"],
  ])("%i → %s", (bytes, text) => expect(formatBytes(bytes)).toBe(text));
});
