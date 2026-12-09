import { describe, expect, it } from "vitest";
import { changeLabel, daysForView, lastTwoWeeks } from "./activity";

const days = Array.from({ length: 37 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 10, 25 + i));
  return { date: d.toISOString().slice(0, 10), you: i, assistant: 1 };
});

describe("activity helpers", () => {
  it("picks this week from the configured first day", () => {
    const monday = daysForView({ weekStartsOn: 1, days }, "2026-12-08", "week");
    expect(monday.map((d) => d.date)).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
    ]);
    const sunday = daysForView({ weekStartsOn: 0, days }, "2026-12-08", "week");
    expect(sunday[0]?.date).toBe("2026-12-06");
  });

  it("fills days the summary left out", () => {
    const week = daysForView({ weekStartsOn: 1, days: [] }, "2026-12-08", "week");
    expect(week).toHaveLength(7);
    expect(week.every((d) => d.you === 0 && d.assistant === 0)).toBe(true);
    expect(daysForView({ weekStartsOn: 1, days: [] }, "2027-02-10", "month")).toHaveLength(28);
  });

  it("picks the calendar month", () => {
    const month = daysForView({ weekStartsOn: 1, days }, "2026-12-08", "month");
    expect(month).toHaveLength(31);
    expect(month[0]?.date).toBe("2026-12-01");
  });

  it("totals the last 7 days and the 7 before", () => {
    const { thisWeek, lastWeek, series } = lastTwoWeeks(days, "2026-12-08", (d) => d.assistant);
    expect(thisWeek).toBe(7);
    expect(lastWeek).toBe(7);
    expect(series).toHaveLength(7);
  });

  it.each([
    [10, 5, "+100%", "up"],
    [5, 10, "−50%", "down"],
    [3, 3, "No change", "flat"],
    [4, 0, "New this week", "up"],
  ] as const)("%i vs %i → %s", (current, previous, text, direction) => {
    expect(changeLabel(current, previous)).toEqual({ text, direction });
  });
});
