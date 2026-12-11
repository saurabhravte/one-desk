import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * Our type-scale utilities (globals.css, DESIGN §3) are font sizes. Without this,
 * tailwind-merge reads `text-button` as a text colour and drops the real colour
 * class next to it (e.g. `text-primary-foreground` on buttons).
 */
export const TYPE_SCALE = [
  "display",
  "h1",
  "h2",
  "h3",
  "button",
  "label",
  "body",
  "meta",
  "lead",
] as const;

const twMerge = extendTailwindMerge({
  extend: { theme: { text: [...TYPE_SCALE] } },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
