/**
 * Every keyboard shortcut in one list (DESIGN §9), shown in the `?` overlay. Global keys
 * are handled by ShortcutsProvider; page keys (inbox, calendar, compose) by their pages.
 * Single keys are ignored while typing and when shortcuts are switched off in Settings;
 * ⌘/Ctrl combinations always work.
 */
export type ShortcutScope =
  "Everywhere" | "Lists" | "Inbox and conversations" | "Writing" | "Calendar";

export type Shortcut = { keys: string[]; label: string; scope: ShortcutScope };

export const SHORTCUTS: Shortcut[] = [
  { keys: ["⌘K"], label: "Command palette", scope: "Everywhere" },
  { keys: ["⌘J"], label: "Overview: missed, incoming, upcoming", scope: "Everywhere" },
  { keys: ["?"], label: "Show these shortcuts", scope: "Everywhere" },
  { keys: ["/"], label: "Search", scope: "Everywhere" },
  { keys: ["c"], label: "Write an email", scope: "Everywhere" },
  { keys: ["z"], label: "Undo the last action", scope: "Everywhere" },
  { keys: ["g", "d"], label: "Go to Home", scope: "Everywhere" },
  { keys: ["g", "i"], label: "Go to Inbox", scope: "Everywhere" },
  { keys: ["g", "c"], label: "Go to Calendar", scope: "Everywhere" },
  { keys: ["g", "a"], label: "Go to Assistant", scope: "Everywhere" },
  { keys: ["g", "s"], label: "Go to Search", scope: "Everywhere" },
  { keys: ["g", "h"], label: "Go to History", scope: "Everywhere" },
  { keys: ["g", "n"], label: "Go to Connect apps", scope: "Everywhere" },
  { keys: ["g", "r"], label: "Go to Feature requests", scope: "Everywhere" },
  { keys: ["g", ","], label: "Go to Settings", scope: "Everywhere" },
  { keys: ["j"], label: "Next item", scope: "Lists" },
  { keys: ["k"], label: "Previous item", scope: "Lists" },
  { keys: ["Enter"], label: "Open", scope: "Lists" },
  { keys: ["Esc"], label: "Close / back to the list", scope: "Lists" },
  { keys: ["r"], label: "Reply", scope: "Inbox and conversations" },
  { keys: ["a"], label: "Reply all", scope: "Inbox and conversations" },
  { keys: ["f"], label: "Forward", scope: "Inbox and conversations" },
  { keys: ["e"], label: "Archive", scope: "Inbox and conversations" },
  { keys: ["#"], label: "Move to trash", scope: "Inbox and conversations" },
  { keys: ["⇧U"], label: "Mark unread", scope: "Inbox and conversations" },
  { keys: ["⌘Enter"], label: "Preview & send", scope: "Writing" },
  { keys: ["w"], label: "Week view", scope: "Calendar" },
  { keys: ["m"], label: "Month view", scope: "Calendar" },
  { keys: ["t"], label: "Today", scope: "Calendar" },
  { keys: ["n"], label: "New event", scope: "Calendar" },
  { keys: ["←", "→"], label: "Previous / next", scope: "Calendar" },
];

/** `g` then a key. */
export const GO_TO = {
  d: "/",
  i: "/inbox",
  c: "/calendar",
  a: "/ai",
  s: "/search",
  h: "/history",
  n: "/integrations",
  r: "/requests",
  ",": "/settings",
} as const;

/** True while typing in a field (single-key shortcuts stay quiet then). */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']"),
  );
}

/** A dialog, menu or popover is open: its own keys come first. */
export function overlayOpen(): boolean {
  return Boolean(
    document.querySelector(
      "[role='dialog'], [role='alertdialog'], [role='menu'], [data-radix-popper-content-wrapper]",
    ),
  );
}
