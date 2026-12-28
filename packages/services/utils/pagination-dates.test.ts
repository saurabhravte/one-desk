import { describe, expect, it } from "vitest";
import {
  canonicalTimeZone,
  greetingPeriod,
  isValidTimeZone,
  localDateKey,
  localDayRange,
  localHour,
  timeZoneOffsetMinutes,
} from "./dates";
import { ValidationError } from "./errors";
import { decodeCursor, encodeCursor, pageInputSchema, toPage } from "./pagination";

describe("cursor pagination", () => {
  const rows = Array.from({ length: 4 }, (_, i) => ({
    id: `00000000-0000-4000-8000-00000000000${i}`,
    at: `2026-12-0${i + 1}T00:00:00.000Z`,
  }));

  it("returns a next cursor only when there is another page", () => {
    const page = toPage(rows, 3, (r) => ({ k: r.at, id: r.id }));
    expect(page.items).toHaveLength(3);
    expect(page.nextCursor).not.toBeNull();
    expect(decodeCursor(page.nextCursor ?? "")).toEqual({ k: rows[2]?.at, id: rows[2]?.id });
    expect(toPage(rows.slice(0, 3), 3, (r) => ({ k: r.at, id: r.id })).nextCursor).toBeNull();
  });

  it("round-trips cursors and rejects tampered ones in plain language", () => {
    const cursor = encodeCursor({
      k: "2026-12-07T00:00:00Z",
      id: "00000000-0000-4000-8000-000000000001",
    });
    expect(decodeCursor(cursor).k).toBe("2026-12-07T00:00:00Z");
    expect(() => decodeCursor("not-a-cursor")).toThrow(ValidationError);
  });

  it("caps page size at 100 and defaults to 25", () => {
    expect(pageInputSchema.parse({}).limit).toBe(25);
    expect(() => pageInputSchema.parse({ limit: 101 })).toThrow();
  });
});

describe("time zones", () => {
  // 2026-12-07 03:00 UTC = 08:30 in Kolkata, 19:00 (Dec 6) in Los Angeles
  const instant = new Date("2026-12-07T03:00:00Z");

  it("validates IANA zones", () => {
    expect(isValidTimeZone("Asia/Kolkata")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
  });

  it("gives the local date and hour", () => {
    expect(localDateKey(instant, "Asia/Kolkata")).toBe("2026-12-07");
    expect(localHour(instant, "Asia/Kolkata")).toBe(8);
    expect(localDateKey(instant, "America/Los_Angeles")).toBe("2026-12-06");
    expect(localHour(instant, "America/Los_Angeles")).toBe(19);
  });

  it("knows the offset, including half-hour zones", () => {
    expect(timeZoneOffsetMinutes(instant, "Asia/Kolkata")).toBe(330);
    expect(timeZoneOffsetMinutes(instant, "UTC")).toBe(0);
  });

  it("finds the start and end of the user's local day", () => {
    const { start, end } = localDayRange(instant, "Asia/Kolkata");
    expect(start.toISOString()).toBe("2026-12-06T18:30:00.000Z");
    expect(end.toISOString()).toBe("2026-12-07T18:30:00.000Z");
  });

  it("handles a day with a DST change (23 hours)", () => {
    const { start, end } = localDayRange(new Date("2026-03-08T12:00:00Z"), "America/New_York");
    expect((end.getTime() - start.getTime()) / 3_600_000).toBe(23);
  });

  it("maps hours to greeting periods (PRD FR-D2)", () => {
    expect([4, 5, 11, 12, 16, 17, 21, 22].map(greetingPeriod)).toEqual([
      "night",
      "morning",
      "morning",
      "afternoon",
      "afternoon",
      "evening",
      "evening",
      "night",
    ]);
  });
});

describe("canonicalTimeZone", () => {
  it("swaps old names browsers report for current ones, and leaves the rest alone", () => {
    expect(canonicalTimeZone("Asia/Calcutta")).toBe("Asia/Kolkata");
    expect(canonicalTimeZone("Europe/Kiev")).toBe("Europe/Kyiv");
    expect(canonicalTimeZone("Asia/Saigon")).toBe("Asia/Ho_Chi_Minh");
    expect(canonicalTimeZone("Asia/Kolkata")).toBe("Asia/Kolkata");
    expect(canonicalTimeZone("UTC")).toBe("UTC");
  });

  it("maps only to names the runtime knows", () => {
    for (const old of ["Asia/Calcutta", "Asia/Katmandu", "America/Buenos_Aires", "Pacific/Truk"]) {
      expect(isValidTimeZone(canonicalTimeZone(old))).toBe(true);
    }
  });
});
