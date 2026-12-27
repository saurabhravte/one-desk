/**
 * Calendar date maths in a given IANA zone (T4.3, T4.4). Days are "YYYY-MM-DD" keys;
 * instants are Dates. Pure functions, so the week and month grids are easy to test.
 */

export type CalendarView = "week" | "month";

/** A positioned timed event in one day column (percentages of the day). */
export type DayLayout<T> = {
  item: T;
  top: number;
  height: number;
  column: number;
  columns: number;
};

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

function parts(date: Date, timeZone: string): Record<string, string> {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
}

/** The local date of an instant in `timeZone`. */
export function dateKey(date: Date, timeZone: string): string {
  const p = parts(date, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

/** True for a real "YYYY-MM-DD" date. */
export function isDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function addDays(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addMonths(key: string, months: number): string {
  const [y, m] = key.split("-").map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  return first.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(key: string): number {
  return new Date(`${key}T00:00:00Z`).getUTCDay();
}

export function startOfWeek(key: string, weekStartsOn: number): string {
  return addDays(key, -((weekday(key) - weekStartsOn + 7) % 7));
}

/** Offset of `timeZone` from UTC at `date`, in minutes. */
function offsetMinutes(date: Date, timeZone: string): number {
  const p = parts(date, timeZone);
  const asUtc = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!);
  return Math.round((asUtc - Math.floor(date.getTime() / MINUTE_MS) * MINUTE_MS) / MINUTE_MS);
}

/** The instant a local day begins in `timeZone` (handles DST changes). */
export function startOfDay(key: string, timeZone: string): Date {
  const guess = new Date(`${key}T00:00:00Z`);
  let start = new Date(guess.getTime() - offsetMinutes(guess, timeZone) * MINUTE_MS);
  start = new Date(guess.getTime() - offsetMinutes(start, timeZone) * MINUTE_MS);
  return start;
}

/** The instant of a local wall-clock time ("HH:MM") on `day` in `timeZone` (DST-aware). */
export function zonedInstant(day: string, time: string, timeZone: string): Date {
  const [y, mo, d] = day.split("-").map(Number) as [number, number, number];
  const [h, mi] = time.split(":").map(Number) as [number, number];
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  let at = wall - offsetMinutes(new Date(wall), timeZone) * MINUTE_MS;
  at = wall - offsetMinutes(new Date(at), timeZone) * MINUTE_MS;
  return new Date(at);
}

/** "HH:MM" (24-hour) of an instant in `timeZone`. */
export function timeKey(date: Date, timeZone: string): string {
  const p = parts(date, timeZone);
  return `${p.hour}:${p.minute}`;
}

/** The days a view shows: 7 for a week, 42 (six weeks) for a month. */
export function viewDays(view: CalendarView, key: string, weekStartsOn: number): string[] {
  const first =
    view === "week"
      ? startOfWeek(key, weekStartsOn)
      : startOfWeek(`${key.slice(0, 7)}-01`, weekStartsOn);
  const count = view === "week" ? 7 : 42;
  return Array.from({ length: count }, (_, i) => addDays(first, i));
}

/** [from, to) of a view as ISO instants: local midnight to local midnight. */
export function viewRange(
  view: CalendarView,
  key: string,
  weekStartsOn: number,
  timeZone: string,
): { from: string; to: string } {
  const days = viewDays(view, key, weekStartsOn);
  return {
    from: startOfDay(days[0]!, timeZone).toISOString(),
    to: startOfDay(addDays(days[days.length - 1]!, 1), timeZone).toISOString(),
  };
}

/** The same place one view earlier or later. */
export function shiftDate(view: CalendarView, key: string, step: number): string {
  return view === "week" ? addDays(key, 7 * step) : addMonths(key, step);
}

/** "December 2026", or "21 – 27 Dec 2026" / "28 Dec 2026 – 3 Jan 2027" for a week. */
export function viewTitle(view: CalendarView, key: string, weekStartsOn: number, locale?: string) {
  const at = (k: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options }).format(
      new Date(`${k}T00:00:00Z`),
    );
  if (view === "month") return at(key, { month: "long", year: "numeric" });
  const days = viewDays("week", key, weekStartsOn);
  const first = days[0]!;
  const last = days[6]!;
  const range = new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return range.formatRange(new Date(`${first}T00:00:00Z`), new Date(`${last}T00:00:00Z`));
}

/** The dates an all-day event covers (stored 00:00 UTC to the exclusive end date). */
export function allDayKeys(startAt: string, endAt: string): string[] {
  const first = startAt.slice(0, 10);
  const end = endAt.slice(0, 10);
  const out: string[] = [];
  for (let k = first; k < end && out.length < 400; k = addDays(k, 1)) out.push(k);
  return out.length ? out : [first];
}

/** Minutes since local midnight of `day` (clamped to the day). */
export function minutesInto(day: string, instant: Date, timeZone: string): number {
  const start = startOfDay(day, timeZone).getTime();
  const end = startOfDay(addDays(day, 1), timeZone).getTime();
  const clamped = Math.min(Math.max(instant.getTime(), start), end);
  return ((clamped - start) / (end - start)) * 24 * 60;
}

/**
 * Lays out the timed events of one day: each gets a top and height (percent of the
 * day) and a column among the events it overlaps, so side-by-side events never cover
 * each other. Events shorter than 25 minutes are drawn 25 minutes tall (one line of text).
 */
export function layoutDay<T extends { startAt: string; endAt: string }>(
  items: T[],
  day: string,
  timeZone: string,
): DayLayout<T>[] {
  const MIN_MINUTES = 25;
  const placed = items
    .map((item) => {
      const start = minutesInto(day, new Date(item.startAt), timeZone);
      const end = Math.max(minutesInto(day, new Date(item.endAt), timeZone), start + MIN_MINUTES);
      return { item, start, end: Math.min(end, 24 * 60) };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const out: DayLayout<T>[] = [];
  // Groups of events that overlap one another share the width.
  let group: { item: T; start: number; end: number; column: number }[] = [];
  let groupEnd = -1;
  const flush = () => {
    const columns = Math.max(1, ...group.map((g) => g.column + 1));
    for (const g of group) {
      out.push({
        item: g.item,
        top: (g.start / (24 * 60)) * 100,
        height: ((g.end - g.start) / (24 * 60)) * 100,
        column: g.column,
        columns,
      });
    }
    group = [];
  };
  for (const p of placed) {
    if (p.start >= groupEnd) {
      flush();
      groupEnd = -1;
    }
    const taken = new Set(group.filter((g) => g.end > p.start).map((g) => g.column));
    let column = 0;
    while (taken.has(column)) column++;
    group.push({ ...p, column });
    groupEnd = Math.max(groupEnd, p.end);
  }
  flush();
  return out;
}

/** Whether a timed event touches the local day `day`. */
export function onDay(event: { startAt: string; endAt: string }, day: string, timeZone: string) {
  const start = startOfDay(day, timeZone).getTime();
  const end = startOfDay(addDays(day, 1), timeZone).getTime();
  const s = Date.parse(event.startAt);
  const e = Math.max(Date.parse(event.endAt), s + 1);
  return s < end && e > start;
}

export { DAY_MS };
