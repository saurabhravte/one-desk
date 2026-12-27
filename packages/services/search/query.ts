/**
 * Turns friendly filters into a Gmail search string (T8.6). People never type
 * operators: anything in the text that looks like one (`from:x`, `-word`, `OR`,
 * quotes, brackets) becomes plain words.
 */
import { timeZoneOffsetMinutes } from "../utils/dates";
import type { SearchInput } from "./model";

const EMAIL = /^[^\s@"()<>]+@[^\s@"()<>]+\.[^\s@"()<>]+$/;

/** Plain words only: no operators, quotes, brackets or leading minus. */
export function plainWords(text: string): string {
  return text
    .replace(/["(){}\[\]<>]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/:/g, " ").replace(/^[-+~]+/, ""))
    .flatMap((w) => w.split(/\s+/))
    .filter((w) => w && w !== "OR" && w !== "AND")
    .join(" ")
    .slice(0, 200);
}

function quoted(value: string): string {
  return `"${value.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim()}"`;
}

/**
 * Gmail reads `after:2026/12/01` in Pacific time, so days are sent as epoch seconds: the
 * moment that day starts where the person is.
 */
export function dayStartSeconds(isoDay: string, timeZone: string, plusDays = 0): number {
  const guess = new Date(`${isoDay}T00:00:00Z`);
  guess.setUTCDate(guess.getUTCDate() + plusDays);
  // Correct by the zone's offset at that moment (twice, to settle across DST changes).
  let start = guess.getTime() - timeZoneOffsetMinutes(guess, timeZone) * 60_000;
  start = guess.getTime() - timeZoneOffsetMinutes(new Date(start), timeZone) * 60_000;
  return Math.floor(start / 1000);
}

export function compileGmailQuery(input: Partial<SearchInput>, timeZone = "UTC"): string {
  const parts: string[] = [];
  const words = plainWords(input.text ?? "");
  if (words) parts.push(words);
  if (input.from) {
    const from = input.from.trim();
    parts.push(EMAIL.test(from) ? `from:${from}` : `from:${quoted(from)}`);
  }
  if (input.after) parts.push(`after:${dayStartSeconds(input.after, timeZone)}`);
  // Gmail's `before` leaves that moment out; ours includes the whole end day.
  if (input.before) parts.push(`before:${dayStartSeconds(input.before, timeZone, 1)}`);
  if (input.hasAttachment) parts.push("has:attachment");
  if (input.unread) parts.push("is:unread");
  if (input.label) parts.push(`label:${quoted(input.label.name)}`);
  return parts.join(" ");
}

/** Reciprocal rank fusion: each list adds 1 / (k + rank) for the items it found. */
export function fuse<T extends { key: string }>(
  lists: { source: "words" | "meaning" | "gmail"; items: T[] }[],
  k = 60,
): { item: T; score: number; sources: ("words" | "meaning" | "gmail")[] }[] {
  const merged = new Map<
    string,
    { item: T; score: number; sources: ("words" | "meaning" | "gmail")[] }
  >();
  for (const list of lists) {
    list.items.forEach((item, rank) => {
      const entry = merged.get(item.key) ?? { item, score: 0, sources: [] };
      entry.score += 1 / (k + rank + 1);
      if (!entry.sources.includes(list.source)) entry.sources.push(list.source);
      merged.set(item.key, entry);
    });
  }
  return [...merged.values()].sort((a, b) => b.score - a.score);
}
