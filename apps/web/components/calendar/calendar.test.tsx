/**
 * The calendar page in the browser (T4.3–T4.6; PRD FR-C1; DESIGN §5 Calendar): week by
 * default, month remembered, moving by buttons and keys, event details, the chip
 * styles, connect / importing / empty / error states, phones, and the ranges fetched
 * ahead. Times are built in the test machine's own zone, so it passes anywhere.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, renderApp, resetApi } from "~/router/testing";
import { calendar, fakeEvent, setCalendar } from "~/router/test-api";
import { dateKey, shiftDate, startOfDay, viewRange, viewTitle } from "~/lib/calendar-dates";
import { dayLabel } from "./week-view";

vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);
vi.mock("@clerk/nextjs", async () => (await import("~/router/test-api")).clerkMock);

Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => undefined;
Element.prototype.scrollIntoView ??= () => undefined;

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const DAY = "2026-12-24"; // a Thursday
/** An instant `hours` after local midnight of `day`. */
const local = (day: string, hours: number) =>
  new Date(startOfDay(day, TZ).getTime() + hours * 3_600_000).toISOString();
const longDay = (day: string) => dayLabel(day, { weekday: "long", day: "numeric", month: "long" });
const plain = (s: string) => s.replace(/\s+/g, " ");

function heading() {
  return plain(screen.getByRole("heading", { level: 1 }).textContent ?? "");
}

beforeEach(() => {
  resetApi();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the week (T4.3)", () => {
  it("opens on the week with events on their days, all-day events on top", async () => {
    setCalendar([
      fakeEvent({ title: "Standup", startAt: local(DAY, 9), endAt: local(DAY, 9.5) }),
      fakeEvent({
        title: "Lunch with Sam",
        startAt: local("2026-12-22", 13),
        endAt: local("2026-12-22", 14),
      }),
      fakeEvent({
        title: "Christmas",
        allDay: true,
        startAt: "2026-12-25T00:00:00.000Z",
        endAt: "2026-12-26T00:00:00.000Z",
      }),
    ]);
    await renderApp(`/app/calendar?date=${DAY}`);

    expect(heading()).toBe(plain(viewTitle("week", DAY, 1)));
    expect(await screen.findByRole("button", { name: /^Standup/ })).toBeTruthy();
    const thursday = screen.getByRole("region", { name: new RegExp(`^${longDay(DAY)}`) });
    expect(within(thursday).getByRole("button", { name: /^Standup/ })).toBeTruthy();
    const tuesday = screen.getByRole("region", { name: new RegExp(`^${longDay("2026-12-22")}`) });
    expect(within(tuesday).getByRole("button", { name: /^Lunch with Sam/ })).toBeTruthy();
    const allDay = screen.getByRole("list", { name: `All day, ${longDay("2026-12-25")}` });
    expect(within(allDay).getByRole("button", { name: /^Christmas, All day/ })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Week" }).getAttribute("aria-checked")).toBe("true");
  });

  it("reloads the week from Google and fetches the weeks either side ahead", async () => {
    await renderApp(`/app/calendar?date=${DAY}`);
    const week = viewRange("week", DAY, 1, TZ);
    await waitFor(() => expect(api.calendarSync).toHaveBeenCalledWith(week));
    await waitFor(() => {
      const asked = api.calendarRange.mock.calls.map(([input]) => input.from);
      expect(asked).toEqual(
        expect.arrayContaining([
          week.from,
          viewRange("week", shiftDate("week", DAY, -1), 1, TZ).from,
          viewRange("week", shiftDate("week", DAY, 1), 1, TZ).from,
        ]),
      );
    });
  });
});

describe("moving around (T4.4, keyboard)", () => {
  it("goes back and forward by week, to today, and by the keys", async () => {
    const user = userEvent.setup();
    const { router } = await renderApp(`/app/calendar?date=${DAY}`);
    await user.click(screen.getByRole("button", { name: "Next week" }));
    await waitFor(() => expect(heading()).toBe(plain(viewTitle("week", "2026-12-31", 1))));

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    await waitFor(() => expect(heading()).toBe(plain(viewTitle("week", DAY, 1))));

    fireEvent.keyDown(window, { key: "m" });
    await waitFor(() => expect(heading()).toBe(plain(viewTitle("month", DAY, 1))));
    expect(api.setCalendarView).toHaveBeenCalledWith({ view: "month" });

    fireEvent.keyDown(window, { key: "t" });
    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({ date: dateKey(new Date(), TZ) }),
    );

    // Keys typed into a field are left alone.
    await user.click(screen.getByRole("button", { name: "Today" }));
    const before = router.state.location.search;
    const field = document.createElement("input");
    document.body.append(field);
    fireEvent.keyDown(field, { key: "w" });
    expect(router.state.location.search).toEqual(before);
    field.remove();
  });

  it("switches to month, remembers it, and opens a day's week from the month", async () => {
    const user = userEvent.setup();
    setCalendar([fakeEvent({ title: "Standup", startAt: local(DAY, 9), endAt: local(DAY, 9.5) })]);
    const { router } = await renderApp(`/app/calendar?date=${DAY}`);
    await user.click(screen.getByRole("radio", { name: "Month" }));
    await waitFor(() => expect(heading()).toBe(plain(viewTitle("month", DAY, 1))));
    expect(api.setCalendarView).toHaveBeenCalledWith({ view: "month" });
    expect(calendar.preferences.view).toBe("month");

    const cell = screen
      .getByRole("button", { name: new RegExp(`^Open the week of ${longDay(DAY)}`) })
      .closest("li")!;
    expect(within(cell).getByRole("button", { name: /^.*Standup/ })).toBeTruthy();
    await user.click(
      within(cell).getByRole("button", { name: new RegExp(`^Open the week of ${longDay(DAY)}`) }),
    );
    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({ view: "week", date: DAY }),
    );
  });

  it("opens on month when that's the saved choice", async () => {
    setCalendar([], { preferences: { view: "month" } });
    await renderApp("/app/calendar");
    await waitFor(() =>
      expect(heading()).toBe(plain(viewTitle("month", dateKey(new Date(), TZ), 1))),
    );
    expect(screen.getByRole("radio", { name: "Month" }).getAttribute("aria-checked")).toBe("true");
  });

  it("ignores a bad date or view in the address", async () => {
    await renderApp("/app/calendar?date=../etc&view=year");
    const today = dateKey(new Date(), TZ);
    await waitFor(() => expect(heading()).toBe(plain(viewTitle("week", today, 1))));
    expect(api.calendarRange).toHaveBeenCalledWith(viewRange("week", today, 1, TZ));
  });
});

describe("an event", () => {
  it("shows when, where, the Meet link, guests and notes", async () => {
    const user = userEvent.setup();
    const event = fakeEvent({
      title: "Design review",
      startAt: local(DAY, 15),
      endAt: local(DAY, 16),
      location: "Room 4",
      meetUrl: "https://meet.google.com/abc-defg-hij",
      htmlLink: "https://www.google.com/calendar/event?eid=x",
      isOrganizer: false,
      myResponse: "accepted",
      attendeeCount: 2,
      recurring: true,
    });
    setCalendar([event], {
      details: {
        [event.id]: {
          description: "Bring the numbers",
          attendees: [
            {
              email: "asha@example.com",
              name: "Asha Rao",
              response: "accepted",
              organizer: true,
              optional: false,
              self: false,
            },
            {
              email: "sam@example.com",
              name: "",
              response: "tentative",
              organizer: false,
              optional: false,
              self: false,
            },
          ],
        },
      },
    });
    await renderApp(`/app/calendar?date=${DAY}`);
    await user.click(await screen.findByRole("button", { name: /^Design review/ }));

    const details = await screen.findByRole("group", { name: "Event details" });
    expect(within(details).getByRole("heading", { name: "Design review" })).toBeTruthy();
    expect(within(details).getByText("Room 4")).toBeTruthy();
    expect(within(details).getByText(/Repeats/)).toBeTruthy();
    expect(
      within(details).getByRole("link", { name: "Join Google Meet" }).getAttribute("href"),
    ).toBe("https://meet.google.com/abc-defg-hij");
    expect(await within(details).findByText("Asha Rao (organiser)")).toBeTruthy();
    expect(within(details).getByText("sam@example.com")).toBeTruthy();
    expect(within(details).getByText("Maybe")).toBeTruthy();
    expect(within(details).getByText("Bring the numbers")).toBeTruthy();
    const open = within(details).getByRole("link", { name: /Open in Google Calendar/ });
    expect(open.getAttribute("target")).toBe("_blank");
    expect(open.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("is outlined while undecided and struck through when declined, in words too", async () => {
    setCalendar([
      fakeEvent({
        title: "Maybe this",
        startAt: local(DAY, 9),
        endAt: local(DAY, 10),
        myResponse: "needs_action",
        isOrganizer: false,
      }),
      fakeEvent({
        title: "Not going",
        startAt: local(DAY, 11),
        endAt: local(DAY, 12),
        myResponse: "declined",
        isOrganizer: false,
      }),
    ]);
    await renderApp(`/app/calendar?date=${DAY}`);
    const maybe = await screen.findByRole("button", { name: /^Maybe this.*not confirmed/ });
    expect(maybe.className).toContain("border-dashed");
    const declined = screen.getByRole("button", { name: /^Not going.*you declined/ });
    expect(declined.className).toContain("line-through");
  });
});

describe("states", () => {
  it("asks to connect Google Calendar first", async () => {
    setCalendar([], { sync: { connected: false } });
    await renderApp(`/app/calendar?date=${DAY}`);
    expect(
      (await screen.findByRole("link", { name: "Connect Google Calendar" })).getAttribute("href"),
    ).toBe("/app/integrations");
  });

  it("says when it's still bringing events in, and when the week is empty", async () => {
    setCalendar([], { sync: { importing: true } });
    const first = await renderApp(`/app/calendar?date=${DAY}`);
    expect(await screen.findByText(/Bringing in your calendar/)).toBeTruthy();
    first.unmount();

    setCalendar([]);
    await renderApp(`/app/calendar?date=${DAY}`);
    expect(await screen.findByText("Nothing on your calendar this week.")).toBeTruthy();
  });

  it("explains when the calendar couldn't load, and tries again", async () => {
    const user = userEvent.setup();
    api.calendarRange.mockRejectedValue(new Error("down"));
    await renderApp(`/app/calendar?date=${DAY}`);
    // One retry first (not a 4xx), then the message.
    expect(
      await screen.findByText(/We couldn.t load your calendar/, undefined, { timeout: 5_000 }),
    ).toBeTruthy();
    api.calendarRange.mockImplementation(async () => ({ events: [], sync: calendar.sync }));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Nothing on your calendar this week.")).toBeTruthy();
  });
});

describe("on a phone", () => {
  it("lists the week day by day, with a Join button for Meet", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("max-width"),
          media: query,
          onchange: null,
          addListener: () => undefined,
          removeListener: () => undefined,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          dispatchEvent: () => false,
        }) as MediaQueryList,
    );
    setCalendar([
      fakeEvent({
        title: "Standup",
        startAt: local(DAY, 9),
        endAt: local(DAY, 9.5),
        meetUrl: "https://meet.google.com/abc-defg-hij",
      }),
    ]);
    await renderApp(`/app/calendar?date=${DAY}`);
    const thursday = (
      await screen.findByRole("heading", { name: new RegExp(`^${longDay(DAY)}`) })
    ).closest("li")!;
    expect(within(thursday).getByText("Standup")).toBeTruthy();
    expect(
      within(thursday)
        .getByRole("link", { name: "Join Google Meet for Standup" })
        .getAttribute("href"),
    ).toBe("https://meet.google.com/abc-defg-hij");
    const monday = screen
      .getByRole("heading", { name: new RegExp(`^${longDay("2026-12-21")}`) })
      .closest("li")!;
    expect(within(monday).getByText("Nothing planned")).toBeTruthy();
    // No week grid on a phone.
    expect(screen.queryByTestId("week-scroller")).toBeNull();
    await act(async () => undefined);
  });
});
