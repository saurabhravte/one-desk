/**
 * Time-zone helpers. Time is server-authoritative; the user's IANA zone lives in
 * `user_settings.timezone` (ARCHITECTURE §17).
 */

/**
 * Old names that browsers still report (they follow Unicode CLDR, which keeps the first
 * name a zone had) mapped to the current IANA name. Newer tzdata packages, such as
 * Debian's since 2024 (used by the pgvector/pgvector:pg17 image), leave the old names
 * out, and Postgres then rejects them: `time zone "Asia/Calcutta" not recognized`.
 */
const LEGACY_TIME_ZONES: Readonly<Record<string, string>> = {
  "Africa/Asmera": "Africa/Asmara",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Catamarca": "America/Argentina/Catamarca",
  "America/Coral_Harbour": "America/Atikokan",
  "America/Cordoba": "America/Argentina/Cordoba",
  "America/Godthab": "America/Nuuk",
  "America/Indianapolis": "America/Indiana/Indianapolis",
  "America/Jujuy": "America/Argentina/Jujuy",
  "America/Louisville": "America/Kentucky/Louisville",
  "America/Mendoza": "America/Argentina/Mendoza",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Europe/Kiev": "Europe/Kyiv",
  "Pacific/Enderbury": "Pacific/Kanton",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Truk": "Pacific/Chuuk",
};

/** The current IANA name for a zone, so Postgres always knows it ("Asia/Calcutta" → "Asia/Kolkata"). */
export function canonicalTimeZone(timeZone: string): string {
  return LEGACY_TIME_ZONES[timeZone] ?? timeZone;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(0);
    return true;
  } catch {
    return false;
  }
}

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

/** The user's local calendar date, "YYYY-MM-DD". */
export function localDateKey(date: Date, timeZone: string): string {
  const p = parts(date, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

/** The user's local hour, 0–23. */
export function localHour(date: Date, timeZone: string): number {
  return Number(parts(date, timeZone).hour);
}

export type GreetingPeriod = "morning" | "afternoon" | "evening" | "night";

/** morning 05:00–11:59, afternoon 12:00–16:59, evening 17:00–21:59, night 22:00–04:59 (PRD FR-D2). */
export function greetingPeriod(hour: number): GreetingPeriod {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 22) return "evening";
  return "night";
}

/** Offset of `timeZone` from UTC at `date`, in minutes (e.g. +330 for Asia/Kolkata). */
export function timeZoneOffsetMinutes(date: Date, timeZone: string): number {
  const p = parts(date, timeZone);
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
  );
  return Math.round((asUtc - Math.floor(date.getTime() / 60_000) * 60_000) / 60_000);
}

/** The instant the user's local day containing `date` begins. */
export function startOfLocalDay(date: Date, timeZone: string): Date {
  const [y, m, d] = localDateKey(date, timeZone).split("-").map(Number) as [number, number, number];
  const guess = new Date(Date.UTC(y, m - 1, d));
  // Correct by the zone offset at that moment (twice, to settle across DST changes).
  let start = new Date(guess.getTime() - timeZoneOffsetMinutes(guess, timeZone) * 60_000);
  start = new Date(guess.getTime() - timeZoneOffsetMinutes(start, timeZone) * 60_000);
  return start;
}

/** [start, end) of the user's local day. */
export function localDayRange(date: Date, timeZone: string): { start: Date; end: Date } {
  const start = startOfLocalDay(date, timeZone);
  const next = startOfLocalDay(new Date(start.getTime() + 36 * 3_600_000), timeZone);
  return { start, end: next };
}

/** Calendar-date arithmetic on "YYYY-MM-DD" (no time zone involved). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday for a "YYYY-MM-DD" date. */
export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** First day of the week containing `date`, for a week starting on `weekStartsOn`. */
export function startOfWeek(date: string, weekStartsOn: number): string {
  return addDays(date, -((weekday(date) - weekStartsOn + 7) % 7));
}

/** First and last day of the month containing `date`. */
export function monthBounds(date: string): { start: string; end: string } {
  const start = `${date.slice(0, 7)}-01`;
  return { start, end: addDays(addDays(start, 32).slice(0, 7) + "-01", -1) };
}

/** Every date from `start` to `end`, inclusive. */
export function dateRange(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}
