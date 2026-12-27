/**
 * Creating, changing and deleting events on the calendar page (T4.2, T4.5–T4.7): the
 * quick-create popover on a slot, the full form, guests and Meet, the change showing
 * at once, Undo, the delete confirmation, and errors kept in the form. Times are built
 * in the test machine's own zone.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, renderApp, resetApi } from "~/router/testing";
import { calendar, fakeEvent, setCalendar } from "~/router/test-api";
import { startOfDay } from "~/lib/calendar-dates";
import { dayLabel } from "./week-view";

vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock);
vi.mock("@clerk/nextjs", async () => (await import("~/router/test-api")).clerkMock);

Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => undefined;
Element.prototype.scrollIntoView ??= () => undefined;

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const DAY = "2026-12-24";
const local = (day: string, hours: number) =>
  new Date(startOfDay(day, TZ).getTime() + hours * 3_600_000).toISOString();
const longDay = (day: string) => dayLabel(day, { weekday: "long", day: "numeric", month: "long" });
/** One hour of the week grid, in pixels (jsdom has no layout, so the page uses this). */
const HOUR_PX = 48;

/** An error as the tRPC client raises it (plain words from the server). */
function apiError(message: string, httpStatus: number) {
  return Object.assign(new Error(message), { name: "TRPCClientError", data: { httpStatus } });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  resetApi();
});

describe("quick create on the week (T4.5)", () => {
  it("makes an event at the clicked slot, invites a guest with Meet, shows it at once, and undoes", async () => {
    const user = userEvent.setup();
    await renderApp(`/app/calendar?date=${DAY}`);
    const thursday = await screen.findByRole("region", { name: new RegExp(`^${longDay(DAY)}`) });
    fireEvent.click(thursday, { clientY: 9 * HOUR_PX + 5 });

    const form = await screen.findByRole("form", { name: "New event" });
    expect((within(form).getByLabelText("Date") as HTMLInputElement).value).toBe(DAY);
    expect((within(form).getByLabelText("Start time") as HTMLInputElement).value).toBe("09:00");
    expect((within(form).getByLabelText("End time") as HTMLInputElement).value).toBe("09:30");
    await user.type(within(form).getByLabelText("Title"), "Coffee with Sam");
    await user.type(within(form).getByLabelText("Guests"), "sam@example.com{Enter}");
    const meet = within(form).getByRole("switch", { name: "Add Google Meet video call" });
    expect(meet.getAttribute("aria-checked")).toBe("true");
    expect(within(form).getByText("Google will email this person an invitation.")).toBeTruthy();

    const pending = deferred<Awaited<ReturnType<typeof api.createEvent>>>();
    api.createEvent.mockImplementationOnce(async (fields) => {
      const result = {
        event: fakeEvent({
          title: fields.title ?? "",
          startAt: fields.startAt!,
          endAt: fields.endAt!,
          attendeeCount: 1,
        }),
        invited: 1,
      };
      calendar.events = [...calendar.events, result.event];
      pending.resolve(result);
      return pending.promise;
    });
    await user.click(within(form).getByRole("button", { name: "Save and invite" }));
    expect(api.createEvent).toHaveBeenCalledWith({
      title: "Coffee with Sam",
      allDay: false,
      startAt: local(DAY, 9),
      endAt: local(DAY, 9.5),
      timeZone: TZ,
      location: "",
      description: "",
      guests: ["sam@example.com"],
      meet: true,
    });
    expect(await screen.findByRole("button", { name: /^Coffee with Sam/ })).toBeTruthy();

    expect(
      await screen.findByText("Event created. Google emailed 1 person an invitation."),
    ).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("form", { name: "New event" })).toBeNull());
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(api.deleteEvent).toHaveBeenCalledWith({ id: expect.any(String), timeZone: TZ }),
    );
    expect(await screen.findByText("Undone.")).toBeTruthy();
  });

  it("keeps the form open with the reason when Google refuses, and takes the event back", async () => {
    const user = userEvent.setup();
    api.createEvent.mockRejectedValueOnce(
      apiError("Reconnect Google Calendar to keep going.", 412),
    );
    await renderApp(`/app/calendar?date=${DAY}`);
    fireEvent.click(await screen.findByRole("region", { name: new RegExp(`^${longDay(DAY)}`) }), {
      clientY: 14 * HOUR_PX,
    });
    const form = await screen.findByRole("form", { name: "New event" });
    await user.type(within(form).getByLabelText("Title"), "Doomed");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(
      /Reconnect Google Calendar/,
    );
    expect(screen.queryByRole("button", { name: /^Doomed/ })).toBeNull();
  });

  it("checks the times before sending anything", async () => {
    const user = userEvent.setup();
    await renderApp(`/app/calendar?date=${DAY}`);
    fireEvent.click(await screen.findByRole("region", { name: new RegExp(`^${longDay(DAY)}`) }), {
      clientY: 10 * HOUR_PX,
    });
    const form = await screen.findByRole("form", { name: "New event" });
    fireEvent.change(within(form).getByLabelText("End time"), { target: { value: "09:00" } });
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect((await within(form).findByRole("alert")).textContent).toContain(
      "The event must end after it starts.",
    );
    expect(api.createEvent).not.toHaveBeenCalled();
  });
});

describe("the full form (T4.5)", () => {
  it("opens with New event (and n), and makes an all-day event with a place and notes", async () => {
    const user = userEvent.setup();
    await renderApp(`/app/calendar?date=${DAY}`);
    fireEvent.keyDown(window, { key: "n" });
    const sheet = await screen.findByRole("dialog", { name: "New event" });
    await user.click(within(sheet).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New event" })).toBeNull());

    await user.click(screen.getByRole("button", { name: "New event" }));
    const form = await screen.findByRole("form", { name: "New event" });
    await user.type(within(form).getByLabelText("Title"), "Offsite");
    await user.click(within(form).getByRole("switch", { name: "All day" }));
    fireEvent.change(within(form).getByLabelText("Last day"), {
      target: { value: "2026-12-25" },
    });
    await user.type(within(form).getByLabelText("Location"), "Goa");
    await user.type(within(form).getByLabelText("Notes"), "Bring sunscreen");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Offsite",
          allDay: true,
          startDate: DAY,
          endDate: "2026-12-25",
          location: "Goa",
          description: "Bring sunscreen",
          guests: [],
          meet: false,
        }),
      ),
    );
    expect(await screen.findByText("Event created.")).toBeTruthy();
  });
});

describe("changing and deleting (T4.2, T4.6, T4.7)", () => {
  it("edits from the event's details; the chip changes at once and Undo puts it back", async () => {
    const user = userEvent.setup();
    const event = fakeEvent({ title: "Planning", startAt: local(DAY, 9), endAt: local(DAY, 10) });
    setCalendar([event], {
      details: {
        [event.id]: {
          attendees: [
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
      },
    });
    await renderApp(`/app/calendar?date=${DAY}`);
    await user.click(await screen.findByRole("button", { name: /^Planning/ }));
    const details = await screen.findByRole("group", { name: "Event details" });
    await waitFor(() =>
      expect(within(details).getByRole("button", { name: "Edit" }).hasAttribute("disabled")).toBe(
        false,
      ),
    );
    await user.click(within(details).getByRole("button", { name: "Edit" }));

    const form = await screen.findByRole("form", { name: "Edit event" });
    expect(within(form).getByRole("button", { name: "Remove Sam" })).toBeTruthy();
    const title = within(form).getByLabelText("Title");
    await user.clear(title);
    await user.type(title, "Planning (moved)");
    fireEvent.change(within(form).getByLabelText("Start time"), { target: { value: "11:00" } });
    await user.click(within(form).getByRole("button", { name: "Save and update guests" }));

    await waitFor(() =>
      expect(api.updateEvent).toHaveBeenCalledWith({
        id: event.id,
        fields: expect.objectContaining({
          title: "Planning (moved)",
          startAt: local(DAY, 11),
          endAt: local(DAY, 12),
          guests: ["sam@example.com"],
        }),
      }),
    );
    expect(await screen.findByRole("button", { name: /^Planning \(moved\)/ })).toBeTruthy();
    expect(await screen.findByText("Event updated. Google emailed 1 person.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(api.updateEvent).toHaveBeenLastCalledWith({
        id: event.id,
        fields: expect.objectContaining({ title: "Planning", startAt: local(DAY, 9) }),
      }),
    );
  });

  it("asks before deleting, says guests will be told, removes it at once, and Undo recreates it", async () => {
    const user = userEvent.setup();
    const event = fakeEvent({
      title: "Retro",
      startAt: local(DAY, 15),
      endAt: local(DAY, 16),
      attendeeCount: 2,
    });
    setCalendar([event]);
    await renderApp(`/app/calendar?date=${DAY}`);
    await user.click(await screen.findByRole("button", { name: /^Retro/ }));
    const details = await screen.findByRole("group", { name: "Event details" });
    await user.click(within(details).getByRole("button", { name: "Delete" }));

    const confirm = await screen.findByRole("alertdialog");
    expect(within(confirm).getByText("Delete “Retro”?")).toBeTruthy();
    expect(
      within(confirm).getByText("Google will email the 2 guests that it's cancelled."),
    ).toBeTruthy();
    await user.click(within(confirm).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Retro/ })).toBeNull());
    expect(api.deleteEvent).toHaveBeenCalledWith({ id: event.id, timeZone: TZ });
    expect(
      await screen.findByText("Event deleted. Google told 2 people it's cancelled."),
    ).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(api.createEvent).toHaveBeenCalledWith(expect.objectContaining({ title: "Retro" })),
    );
  });

  it("offers a guest only to remove the event from their calendar", async () => {
    const user = userEvent.setup();
    setCalendar([
      fakeEvent({
        title: "Their meeting",
        startAt: local(DAY, 15),
        endAt: local(DAY, 16),
        isOrganizer: false,
      }),
    ]);
    await renderApp(`/app/calendar?date=${DAY}`);
    await user.click(await screen.findByRole("button", { name: /^Their meeting/ }));
    const details = await screen.findByRole("group", { name: "Event details" });
    expect(within(details).queryByRole("button", { name: "Edit" })).toBeNull();
    await user.click(within(details).getByRole("button", { name: "Remove from my calendar" }));
    const confirm = await screen.findByRole("alertdialog");
    expect(
      within(confirm).getByText(
        "The organiser isn't emailed. You can undo this for a few seconds.",
      ),
    ).toBeTruthy();
    await user.click(within(confirm).getByRole("button", { name: "Keep it" }));
    expect(api.deleteEvent).not.toHaveBeenCalled();
  });

  it("puts the event back and explains when deleting fails", async () => {
    const user = userEvent.setup();
    api.deleteEvent.mockRejectedValueOnce(
      apiError("Google Calendar didn't answer. Try again.", 502),
    );
    setCalendar([fakeEvent({ title: "Sticky", startAt: local(DAY, 15), endAt: local(DAY, 16) })]);
    await renderApp(`/app/calendar?date=${DAY}`);
    await user.click(await screen.findByRole("button", { name: /^Sticky/ }));
    await user.click(
      within(await screen.findByRole("group", { name: "Event details" })).getByRole("button", {
        name: "Delete",
      }),
    );
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }),
    );
    expect(await screen.findByText(/didn.t answer/)).toBeTruthy();
    expect(await screen.findByRole("button", { name: /^Sticky/ })).toBeTruthy();
  });
});
