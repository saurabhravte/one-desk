/**
 * Dates and times in the person's own time zone and locale (DESIGN §12:
 * "Thu 6 Nov, 9:00 AM"). The zone always comes from the API (user_settings.timezone).
 */

/** "Tuesday 8 December, 10:52 pm" (order and wording follow the browser's locale). */
export function formatLongDateTime(date: Date, timeZone: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(date);
}

/** "Thu 6 Nov, 9:00 am" */
export function formatShortDateTime(iso: string, timeZone: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(iso));
}

/** "9:00 am" */
export function formatTime(iso: string, timeZone: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone }).format(
    new Date(iso),
  );
}

/** "just now", "40 sec ago", "3 min ago", "2 hr ago" for the "Last updated" line. */
export function formatAgo(iso: string, now: Date): string {
  const seconds = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds} sec ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

/**
 * Time on a mail row: "9:30 am" today, "8 Dec" this year, "8 Dec 2025" before that.
 * In the browser's zone (synced to the account, D64).
 */
export function formatMailTime(iso: string, now: Date, timeZone?: string, locale?: string): string {
  const date = new Date(iso);
  const opts = timeZone ? { timeZone } : {};
  const day = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { ...opts, dateStyle: "short" }).format(d);
  if (day(date) === day(now)) {
    return new Intl.DateTimeFormat(locale, { ...opts, hour: "numeric", minute: "2-digit" }).format(
      date,
    );
  }
  const year = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { ...opts, year: "numeric" }).format(d);
  return new Intl.DateTimeFormat(locale, {
    ...opts,
    day: "numeric",
    month: "short",
    ...(year(date) === year(now) ? {} : { year: "numeric" }),
  }).format(date);
}

/** "12 KB", "3.4 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
