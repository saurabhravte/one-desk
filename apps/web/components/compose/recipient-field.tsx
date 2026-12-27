"use client";

import { Xmark } from "iconoir-react";
import { useId, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import type { Recipient } from "~/hooks/api/compose";
import { cn } from "~/lib/utils";

const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

/** "Asha Rao <asha@acme.in>", "asha@acme.in" or "<asha@acme.in>" → a recipient, or null. */
export function parseRecipient(text: string): Recipient | null {
  const value = text.trim().replace(/[,;]+$/, "");
  if (!value) return null;
  const angled = /^(.*)<([^<>]+)>$/.exec(value);
  const email = (angled ? angled[2]! : value).trim();
  const name = angled ? angled[1]!.trim().replace(/^"(.*)"$/, "$1") : "";
  return EMAIL.test(email) ? { email, name: name.slice(0, 200) } : null;
}

/** Splits pasted text like "a@x.com, Bob <b@y.com>; c@z.com" into pieces. */
export function splitRecipients(text: string): string[] {
  return text
    .split(/[,;\n]+(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * To / Cc / Bcc as chips (DESIGN §5 Compose): Enter, comma, Tab or leaving the field
 * turns what was typed into a chip; Backspace on an empty field removes the last one.
 * Something that isn't an address stays in the field with a plain message.
 */
export function RecipientField({
  label,
  value,
  onChange,
  autoFocus = false,
}: {
  label: string;
  value: Recipient[];
  onChange: (next: Recipient[]) => void;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const errorId = useId();

  const add = (pieces: string[]): boolean => {
    const added: Recipient[] = [];
    const bad: string[] = [];
    for (const piece of pieces) {
      const r = parseRecipient(piece);
      if (r) added.push(r);
      else bad.push(piece);
    }
    if (added.length) {
      const known = new Set(value.map((r) => r.email.toLowerCase()));
      onChange([...value, ...added.filter((r) => !known.has(r.email.toLowerCase()))]);
    }
    setText(bad.join(", "));
    setError(bad.length ? `“${bad[0]}” isn't an email address.` : null);
    return bad.length === 0;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === "Enter" || e.key === "," || e.key === ";") && text.trim()) {
      e.preventDefault();
      add([text]);
    } else if (e.key === "Tab" && text.trim()) {
      if (!add([text])) e.preventDefault();
    } else if (e.key === "Backspace" && !text && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text");
    if (/[,;\n]/.test(pasted)) {
      e.preventDefault();
      add(splitRecipients(`${text}${pasted}`));
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <div
        className={cn(
          "focus-within:ring-ring/50 flex min-h-11 flex-wrap items-center gap-1.5 rounded-md border px-2 py-1.5 focus-within:ring-[3px]",
          error ? "border-destructive" : "border-input",
        )}
      >
        <label htmlFor={inputId} className="text-small text-muted-foreground min-w-9 shrink-0">
          {label}
        </label>
        <ul aria-label={`${label} recipients`} className="contents">
          {value.map((r) => (
            <li
              key={r.email}
              className="bg-secondary text-secondary-foreground text-small flex max-w-full items-center gap-1 rounded-full py-0.5 pr-1 pl-2.5"
            >
              <span className="truncate" title={r.email}>
                {r.name || r.email}
              </span>
              <button
                type="button"
                aria-label={`Remove ${r.name || r.email}`}
                onClick={() => onChange(value.filter((x) => x.email !== r.email))}
                className="hover:bg-accent flex size-6 items-center justify-center rounded-full"
              >
                <Xmark aria-hidden className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
        <input
          id={inputId}
          type="email"
          multiple
          autoComplete="email"
          autoFocus={autoFocus}
          value={text}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onBlur={() => text.trim() && add([text])}
          className="text-body min-w-24 flex-1 bg-transparent py-1 outline-none"
        />
      </div>
      {error ? (
        <p id={errorId} role="alert" className="text-small text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
