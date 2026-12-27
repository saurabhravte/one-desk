import { describe, expect, it } from "vitest";
import { timedEvent } from "../fake-corsair";
import { MAX_ATTENDEES, MAX_TITLE, https, parseEvent } from "./parse";

describe("parseEvent", () => {
  it("reads a timed event with guests, Meet link and my answer", () => {
    const parsed = parseEvent(
      timedEvent("e1", "2026-12-24T09:30:00+05:30", 45, {
        summary: "  Design review ",
        location: "Room 4",
        etag: '"123"',
        organizer: { email: "asha@example.com" },
        attendees: [
          { email: "asha@example.com", organizer: true, responseStatus: "accepted" },
          { email: "me@gmail.test", self: true, responseStatus: "tentative" },
          { email: "room@resource.calendar.google.com", resource: true },
          { email: "sam@example.com", displayName: "Sam", optional: true },
        ],
        conferenceData: {
          entryPoints: [
            { entryPointType: "phone", uri: "tel:+1-555" },
            { entryPointType: "video", uri: "https://meet.google.com/abc-defg-hij" },
          ],
        },
      }),
    );
    expect(parsed).toMatchObject({
      externalId: "e1",
      title: "Design review",
      location: "Room 4",
      allDay: false,
      startAt: new Date("2026-12-24T04:00:00Z"),
      endAt: new Date("2026-12-24T04:45:00Z"),
      isOrganizer: false,
      organizerEmail: "asha@example.com",
      myResponse: "tentative",
      meetUrl: "https://meet.google.com/abc-defg-hij",
      status: "confirmed",
      etag: '"123"',
    });
    expect(parsed?.attendees.map((a) => [a.email, a.response, a.optional])).toEqual([
      ["asha@example.com", "accepted", false],
      ["me@gmail.test", "tentative", false],
      ["sam@example.com", "needs_action", true],
    ]);
  });

  it("keeps all-day events on their dates, end date exclusive", () => {
    const parsed = parseEvent({
      id: "holiday",
      summary: "Christmas",
      start: { date: "2026-12-25" },
      end: { date: "2026-12-26" },
    });
    expect(parsed).toMatchObject({
      allDay: true,
      startAt: new Date("2026-12-25T00:00:00Z"),
      endAt: new Date("2026-12-26T00:00:00Z"),
      // No organiser named: it's on my calendar, so it's mine.
      isOrganizer: true,
      myResponse: "accepted",
    });
  });

  it("skips cancelled events, working-location markers and events without times", () => {
    expect(parseEvent(timedEvent("c", "2026-12-24T10:00:00Z", 30, { status: "cancelled" }))).toBe(
      null,
    );
    expect(
      parseEvent(timedEvent("w", "2026-12-24T10:00:00Z", 30, { eventType: "workingLocation" })),
    ).toBe(null);
    expect(parseEvent({ id: "x", summary: "No time" })).toBe(null);
    expect(parseEvent({ summary: "No id", start: { date: "2026-12-24" } })).toBe(null);
  });

  it("turns an HTML description into text, and caps long fields", () => {
    const parsed = parseEvent(
      timedEvent("e2", "2026-12-24T10:00:00Z", 30, {
        summary: "x".repeat(MAX_TITLE + 50),
        description: "<p>Agenda:</p><ul><li>Budget</li></ul><script>alert(1)</script>",
        attendees: Array.from({ length: MAX_ATTENDEES + 20 }, (_, i) => ({
          email: `p${i}@example.com`,
        })),
      }),
    );
    expect(parsed?.title).toHaveLength(MAX_TITLE);
    expect(parsed?.description).toContain("Agenda:");
    expect(parsed?.description).toContain("Budget");
    expect(parsed?.description).not.toContain("<");
    expect(parsed?.description).not.toContain("alert");
    expect(parsed?.attendees).toHaveLength(MAX_ATTENDEES);
  });

  it("never keeps a link that isn't https", () => {
    const parsed = parseEvent(
      timedEvent("e3", "2026-12-24T10:00:00Z", 30, {
        hangoutLink: "javascript:alert(1)",
        htmlLink: "http://calendar.example.com/e3",
      }),
    );
    expect(parsed?.meetUrl).toBe(null);
    expect(parsed?.htmlLink).toBe(null);
    expect(https("https://meet.google.com/x")).toBe("https://meet.google.com/x");
    expect(https("not a url")).toBe(null);
  });

  it("never lets an event end before it starts", () => {
    const parsed = parseEvent({
      id: "odd",
      start: { dateTime: "2026-12-24T10:00:00Z" },
      end: { dateTime: "2026-12-24T09:00:00Z" },
    });
    expect(parsed?.endAt).toEqual(parsed?.startAt);
  });
});
