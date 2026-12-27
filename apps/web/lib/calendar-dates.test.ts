import { describe, expect, it } from "vitest";
import {
  addMonths,
  allDayKeys,
  dateKey,
  isDateKey,
  layoutDay,
  minutesInto,
  onDay,
  shiftDate,
  startOfDay,
  viewDays,
  viewRange,
  viewTitle,
} from "./calendar-dates";

describe("calendar dates", () => {
  it("reads the local date of an instant", () => {
    expect(dateKey(new Date("2026-12-24T20:00:00Z"), "Asia/Kolkata")).toBe("2026-12-25");
    expect(dateKey(new Date("2026-12-24T20:00:00Z"), "America/New_York")).toBe("2026-12-24");
  });

  it("checks date keys", () => {
    expect(isDateKey("2026-12-24")).toBe(true);
    expect(isDateKey("2026-02-30")).toBe(false);
    expect(isDateKey("../etc")).toBe(false);
  });

  it("builds a week from the chosen first day, and a six-week month", () => {
    expect(viewDays("week", "2026-12-24", 1)).toEqual([
      "2026-12-21",
      "2026-12-22",
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
      "2026-12-26",
      "2026-12-27",
    ]);
    expect(viewDays("week", "2026-12-24", 0)[0]).toBe("2026-12-20");
    const month = viewDays("month", "2026-12-24", 1);
    expect(month).toHaveLength(42);
    expect(month[0]).toBe("2026-11-30");
    expect(month[41]).toBe("2027-01-10");
  });

  it("turns a view into local-midnight instants, across DST", () => {
    expect(viewRange("week", "2026-12-24", 1, "Asia/Kolkata")).toEqual({
      from: "2026-12-20T18:30:00.000Z",
      to: "2026-12-27T18:30:00.000Z",
    });
    // Week of the US spring change (8 Mar 2026): starts at -05:00, ends at -04:00.
    expect(viewRange("week", "2026-03-10", 1, "America/New_York")).toEqual({
      from: "2026-03-09T04:00:00.000Z",
      to: "2026-03-16T04:00:00.000Z",
    });
    expect(startOfDay("2026-03-08", "America/New_York").toISOString()).toBe(
      "2026-03-08T05:00:00.000Z",
    );
  });

  it("moves by a week or a month", () => {
    expect(shiftDate("week", "2026-12-24", 1)).toBe("2026-12-31");
    expect(shiftDate("month", "2026-12-24", 1)).toBe("2027-01-01");
    expect(addMonths("2027-01-31", -1)).toBe("2026-12-01");
  });

  it("titles a view", () => {
    expect(viewTitle("month", "2026-12-24", 1, "en-GB")).toBe("December 2026");
    // ICU versions differ in the spaces around the dash.
    const plain = (s: string) => s.replace(/\s+/g, " ");
    expect(plain(viewTitle("week", "2026-12-24", 1, "en-GB"))).toMatch(/^21 ?– ?27 Dec 2026$/);
    expect(plain(viewTitle("week", "2026-12-31", 1, "en-GB"))).toBe("28 Dec 2026 – 3 Jan 2027");
  });

  it("lists the dates an all-day event covers", () => {
    expect(allDayKeys("2026-12-25T00:00:00.000Z", "2026-12-26T00:00:00.000Z")).toEqual([
      "2026-12-25",
    ]);
    expect(allDayKeys("2026-12-30T00:00:00.000Z", "2027-01-02T00:00:00.000Z")).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
    ]);
  });

  it("places events in a day, side by side when they overlap", () => {
    const tz = "UTC";
    const e = (id: string, start: string, end: string) => ({
      id,
      startAt: `2026-12-24T${start}:00.000Z`,
      endAt: `2026-12-24T${end}:00.000Z`,
    });
    const out = layoutDay(
      [e("a", "09:00", "10:00"), e("b", "09:30", "10:30"), e("c", "11:00", "11:05")],
      "2026-12-24",
      tz,
    );
    const byId = Object.fromEntries(out.map((o) => [o.item.id, o]));
    expect(byId.a).toMatchObject({ column: 0, columns: 2, top: 37.5 });
    expect(byId.b).toMatchObject({ column: 1, columns: 2 });
    // Alone again, and drawn at least 25 minutes tall (one line of text).
    expect(byId.c).toMatchObject({ column: 0, columns: 1 });
    expect(byId.c!.height).toBeCloseTo((25 / 1440) * 100);
  });

  it("knows which days a timed event touches", () => {
    const overnight = { startAt: "2026-12-24T22:00:00Z", endAt: "2026-12-25T02:00:00Z" };
    expect(onDay(overnight, "2026-12-24", "UTC")).toBe(true);
    expect(onDay(overnight, "2026-12-25", "UTC")).toBe(true);
    expect(onDay(overnight, "2026-12-26", "UTC")).toBe(false);
    expect(minutesInto("2026-12-25", new Date(overnight.endAt), "UTC")).toBe(120);
  });
});
