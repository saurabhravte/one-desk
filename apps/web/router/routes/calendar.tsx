import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { CalendarPage, type CalendarSearch } from "~/components/calendar/calendar-page";
import { isDateKey } from "~/lib/calendar-dates";

/** ?view=week|month and ?date=YYYY-MM-DD; anything else in the address is dropped. */
const searchSchema = z.object({
  view: z.enum(["week", "month"]).optional().catch(undefined),
  date: z.string().refine(isDateKey).optional().catch(undefined),
});

/**
 * /app/calendar (T4.3, T4.4). Every key is returned, undefined when invalid: the
 * router spreads these over the raw address, so a dropped key would keep its raw value.
 */
export const Route = createFileRoute("/calendar")({
  validateSearch: (search): CalendarSearch => {
    const { view, date } = searchSchema.parse(search);
    return { view, date };
  },
  component: Calendar,
});

function Calendar() {
  return <CalendarPage search={Route.useSearch()} />;
}
