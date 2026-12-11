"use client";

import { Check, Xmark } from "iconoir-react";
import { PASSWORD_RULES, passwordStrength } from "~/lib/auth/password";
import { cn } from "~/lib/utils";

// Palette tokens only (DESIGN §2): weak = destructive, okay = muted, strong = steel blue.
const BAR_COLOURS = [
  "bg-destructive",
  "bg-destructive",
  "bg-muted-foreground",
  "bg-ring",
  "bg-ring",
];

/**
 * Strength meter + rule checklist (FR-A4, DESIGN §10: the strength is announced as
 * text, never colour alone).
 */
export function PasswordStrength({
  password,
  email,
  id,
}: {
  password: string;
  email?: string;
  id?: string;
}) {
  const { score, label } = passwordStrength(password, email);
  return (
    <div id={id} className="flex flex-col gap-2">
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3, 4].map((step) => (
          <span
            key={step}
            className={cn(
              "h-1 flex-1 rounded-full",
              password && score >= step ? BAR_COLOURS[score] : "bg-muted",
            )}
          />
        ))}
      </div>
      <p className="text-meta text-muted-foreground" aria-live="polite">
        {password ? `Password strength: ${label}` : "Choose a password"}
      </p>
      <ul className="text-meta flex flex-col gap-1">
        {PASSWORD_RULES.map((rule) => {
          const met = rule.test(password);
          return (
            <li
              key={rule.id}
              className={cn(
                "flex items-center gap-1.5",
                met ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {met ? (
                <Check aria-hidden className="size-4" />
              ) : (
                <Xmark aria-hidden className="size-4" />
              )}
              <span>
                {rule.label}
                <span className="sr-only">{met ? " (done)" : " (not yet)"}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
