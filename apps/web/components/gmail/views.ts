import type { MailView } from "~/hooks/api/gmail";

export const MAIL_VIEWS: MailView[] = [
  "inbox",
  "unread",
  "starred",
  "urgent",
  "important",
  "sent",
  "archive",
  "trash",
];

/** Tabs above the list (DESIGN §5: priority tabs). */
export const TABS: { view: MailView; label: string }[] = [
  { view: "inbox", label: "All" },
  { view: "unread", label: "Unread" },
  { view: "urgent", label: "Urgent" },
  { view: "important", label: "Important" },
  { view: "starred", label: "Starred" },
];

/** Other places, in the folder menu. */
export const FOLDERS: { view: MailView; label: string }[] = [
  { view: "inbox", label: "Inbox" },
  { view: "sent", label: "Sent" },
  { view: "archive", label: "Archive" },
  { view: "trash", label: "Trash" },
];

export const VIEW_TITLE: Record<MailView, string> = {
  inbox: "Inbox",
  unread: "Inbox",
  starred: "Inbox",
  urgent: "Inbox",
  important: "Inbox",
  sent: "Sent",
  archive: "Archive",
  trash: "Trash",
};

/**
 * Search params for /app/inbox (shared by the list and the thread routes). Both are
 * optional, so plain links to a thread work; no view means the inbox.
 */
export type InboxSearch = { view?: MailView | undefined; label?: string | undefined };

/**
 * Both keys are always returned (undefined when missing or invalid): the router spreads
 * this over the raw address, so a key left out would keep its raw, unchecked value.
 */
export function parseInboxSearch(search: Record<string, unknown>): InboxSearch {
  const view = MAIL_VIEWS.includes(search.view as MailView) ? (search.view as MailView) : undefined;
  const label =
    typeof search.label === "string" && /^[A-Za-z0-9_\-:./ ]{1,200}$/.test(search.label)
      ? search.label
      : undefined;
  return { view: view === "inbox" ? undefined : view, label };
}
