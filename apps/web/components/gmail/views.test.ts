import { describe, expect, it } from "vitest";
import { actionMessage, inverseOf, type MailAction } from "~/hooks/api/gmail";
import { parseInboxSearch } from "./views";

describe("parseInboxSearch", () => {
  it("always returns both keys, so the router can't keep a raw, unchecked value", () => {
    expect(Object.keys(parseInboxSearch({ view: "spam", label: "<x>" })).sort()).toEqual([
      "label",
      "view",
    ]);
  });

  it("keeps known views and safe label ids, and drops the rest", () => {
    expect(parseInboxSearch({})).toEqual({});
    expect(parseInboxSearch({ view: "inbox" })).toEqual({});
    expect(parseInboxSearch({ view: "trash" })).toEqual({ view: "trash" });
    expect(parseInboxSearch({ view: "spam" })).toEqual({});
    expect(parseInboxSearch({ label: "Label_12" })).toEqual({ label: "Label_12" });
    expect(parseInboxSearch({ label: "<script>" })).toEqual({});
    expect(parseInboxSearch({ label: "x".repeat(201) })).toEqual({});
  });
});

describe("Undo for quick actions", () => {
  const pairs: [MailAction, MailAction][] = [
    [{ kind: "archive" }, { kind: "unarchive" }],
    [{ kind: "trash" }, { kind: "restore" }],
    [
      { kind: "read", read: true },
      { kind: "read", read: false },
    ],
    [
      { kind: "star", starred: true },
      { kind: "star", starred: false },
    ],
    [
      { kind: "label", labelId: "Label_1", on: true },
      { kind: "label", labelId: "Label_1", on: false },
    ],
  ];

  it("undoes each action with its opposite, both ways", () => {
    for (const [a, b] of pairs) {
      expect(inverseOf(a)).toEqual(b);
      expect(inverseOf(b)).toEqual(a);
    }
  });

  it("offers no Undo for opening a conversation (auto mark-read)", () => {
    expect(inverseOf({ kind: "read", read: true, auto: true })).toBeNull();
  });

  it("says what happened in plain words", () => {
    expect(actionMessage({ kind: "archive" }, 1)).toBe("Conversation archived.");
    expect(actionMessage({ kind: "trash" }, 3)).toBe("3 conversations moved to trash.");
    expect(actionMessage({ kind: "read", read: false }, 1)).toBe("Conversation marked as unread.");
    expect(actionMessage({ kind: "label", labelId: "Label_1", on: true }, 1)).toBe("Label added.");
  });
});
