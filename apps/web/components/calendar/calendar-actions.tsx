"use client";

import { createContext, useContext } from "react";
import type { CalendarEvent, CalendarEventDetail } from "~/hooks/api/calendar";

/**
 * What an event's details can do on the calendar page: edit (opens the sheet) and
 * delete (asks first). Elsewhere (no provider) the details are read-only.
 */
export type CalendarActions = {
  edit: (event: CalendarEvent, detail: CalendarEventDetail | undefined) => void;
  remove: (event: CalendarEvent) => void;
};

export const CalendarActionsContext = createContext<CalendarActions | null>(null);

export function useCalendarActions(): CalendarActions | null {
  return useContext(CalendarActionsContext);
}
