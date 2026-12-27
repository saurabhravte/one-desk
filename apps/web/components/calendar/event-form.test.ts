import { describe, expect, it } from "vitest";
import { fakeEvent } from "~/router/test-api";
import {
  draftAt,
  draftForDay,
  draftFromEvent,
  fieldsFromDraft,
  previewEvent,
  withGuests,
  withStart,
} from "./event-form";

describe("the event form's rules", () => {
  it("starts a new event at the slot, half an hour long", () => {
    expect(draftAt("2026-12-24", 9 * 60)).toMatchObject({
      startDay: "2026-12-24",
      startTime: "09:00",
      endDay: "2026-12-24",
      endTime: "09:30",
      meet: false,
    });
    // The last slot of the day still fits.
    expect(draftAt("2026-12-24", 24 * 60)).toMatchObject({ startTime: "23:30", endTime: "23:59" });
  });

  it("offers the next half hour today, and 09:00 on other days", () => {
    const now = new Date("2026-12-24T09:10:00Z");
    expect(draftForDay("2026-12-24", now, "UTC")).toMatchObject({ startTime: "09:30" });
    expect(draftForDay("2026-12-25", now, "UTC")).toMatchObject({ startTime: "09:00" });
  });

  it("turns days and times in the person's zone into instants, across DST", () => {
    const out = fieldsFromDraft(
      { ...draftAt("2026-03-08", 1 * 60 + 30), endTime: "03:30" },
      "America/New_York",
    );
    // 01:30 EST (-5) to 03:30 EDT (-4): one hour, on the night the clocks change.
    expect(out).toEqual({
      fields: expect.objectContaining({
        allDay: false,
        startAt: "2026-03-08T06:30:00.000Z",
        endAt: "2026-03-08T07:30:00.000Z",
        timeZone: "America/New_York",
      }),
    });
  });

  it("sends all-day events as dates, the last day included", () => {
    const out = fieldsFromDraft(
      { ...draftAt("2026-12-30", 0), allDay: true, endDay: "2026-12-31", title: " Offsite " },
      "Asia/Kolkata",
    );
    expect(out).toEqual({
      fields: expect.objectContaining({
        title: "Offsite",
        allDay: true,
        startDate: "2026-12-30",
        endDate: "2026-12-31",
      }),
    });
  });

  it("says plainly what to fix", () => {
    expect(fieldsFromDraft({ ...draftAt("2026-12-24", 600), endTime: "09:00" }, "UTC")).toEqual({
      error: "The event must end after it starts.",
    });
    expect(
      fieldsFromDraft({ ...draftAt("2026-12-24", 0), allDay: true, endDay: "2026-12-20" }, "UTC"),
    ).toEqual({ error: "The event must end after it starts." });
    expect(fieldsFromDraft({ ...draftAt("2026-12-24", 0), startTime: "" }, "UTC")).toEqual({
      error: "Choose a start and end time.",
    });
  });

  it("moves the end with the start, keeping the length", () => {
    const draft = { ...draftAt("2026-12-24", 23 * 60), endTime: "23:45" };
    expect(withStart(draft, "2026-12-24", "23:30", "UTC")).toMatchObject({
      startTime: "23:30",
      endDay: "2026-12-25",
      endTime: "00:15",
    });
  });

  it("turns Meet on with the first guest, unless the person chose", () => {
    const sam = [{ email: "sam@example.com", name: "" }];
    expect(withGuests(draftAt("2026-12-24", 0), sam).meet).toBe(true);
    expect(withGuests({ ...draftAt("2026-12-24", 0), meetTouched: true }, sam).meet).toBe(false);
  });

  it("opens an existing event in the person's zone, all-day end date included", () => {
    const timed = fakeEvent({
      startAt: "2026-12-24T04:30:00.000Z",
      endAt: "2026-12-24T05:30:00.000Z",
      meetUrl: "https://meet.google.com/x",
    });
    expect(
      draftFromEvent(
        timed,
        {
          ...timed,
          description: "Notes",
          organizerEmail: null,
          timezone: null,
          attendees: [
            {
              email: "me@example.com",
              name: "",
              response: "accepted",
              organizer: true,
              optional: false,
              self: true,
            },
            {
              email: "sam@example.com",
              name: "Sam",
              response: "accepted",
              organizer: false,
              optional: false,
              self: false,
            },
          ],
        },
        "Asia/Kolkata",
      ),
    ).toMatchObject({
      startDay: "2026-12-24",
      startTime: "10:00",
      endTime: "11:00",
      description: "Notes",
      guests: [{ email: "sam@example.com", name: "Sam" }],
      meet: true,
    });
    const holiday = fakeEvent({
      allDay: true,
      startAt: "2026-12-25T00:00:00.000Z",
      endAt: "2026-12-27T00:00:00.000Z",
    });
    expect(draftFromEvent(holiday, undefined, "Asia/Kolkata")).toMatchObject({
      allDay: true,
      startDay: "2026-12-25",
      endDay: "2026-12-26",
    });
  });

  it("previews a saved event the way the server will store it", () => {
    expect(
      previewEvent("x", {
        title: "Offsite",
        allDay: true,
        startDate: "2026-12-30",
        endDate: "2026-12-31",
        timeZone: "UTC",
      }),
    ).toMatchObject({
      allDay: true,
      startAt: "2026-12-30T00:00:00.000Z",
      endAt: "2027-01-01T00:00:00.000Z",
    });
  });
});
