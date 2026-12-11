import { z } from "zod";

/**
 * Password rules shown while typing (FR-A4). Clerk enforces its own policy on the
 * server (length, breached-password check); these rules are the friendly guide and
 * the client-side floor. Passwords never leave the form except to Clerk (FR-A8).
 */
export const PASSWORD_MIN = 8;
/** Clerk's maximum; longer inputs are refused before sending. */
export const PASSWORD_MAX = 72;

export type PasswordRule = {
  id: "length" | "letter" | "number";
  label: string;
  test: (password: string) => boolean;
};

export const PASSWORD_RULES: readonly PasswordRule[] = [
  {
    id: "length",
    label: `At least ${PASSWORD_MIN} characters`,
    test: (p) => p.length >= PASSWORD_MIN,
  },
  { id: "letter", label: "At least one letter", test: (p) => /\p{L}/u.test(p) },
  { id: "number", label: "At least one number", test: (p) => /\p{N}/u.test(p) },
];

export type PasswordStrength = { score: 0 | 1 | 2 | 3 | 4; label: string };

const LABELS = ["Too weak", "Weak", "Okay", "Strong", "Very strong"] as const;

/**
 * A quick, explainable estimate (not a guarantee): rules met, length, character
 * variety, and penalties for repeats, sequences and containing the email name.
 */
export function passwordStrength(password: string, email = ""): PasswordStrength {
  if (!password) return { score: 0, label: LABELS[0] };
  if (!PASSWORD_RULES.every((rule) => rule.test(password))) return { score: 0, label: LABELS[0] };

  let points = 1;
  if (password.length >= 12) points += 1;
  if (password.length >= 16) points += 1;
  const classes = [/\p{Ll}/u, /\p{Lu}/u, /\p{N}/u, /[^\p{L}\p{N}]/u].filter((re) =>
    re.test(password),
  ).length;
  if (classes >= 3) points += 1;
  if (classes === 4) points += 1;

  const lower = password.toLowerCase();
  if (/(.)\1{2,}/u.test(password)) points -= 1;
  if (/(?:0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef|qwer|wert|asdf|password)/.test(lower))
    points -= 1;
  const name = email.split("@")[0]?.toLowerCase() ?? "";
  if (name.length >= 3 && lower.includes(name)) points -= 1;

  const score = Math.max(1, Math.min(4, points)) as PasswordStrength["score"];
  return { score, label: LABELS[score] };
}

export const passwordSchema = z
  .string()
  .max(PASSWORD_MAX, `Use ${PASSWORD_MAX} characters or fewer.`)
  .refine((p) => PASSWORD_RULES.every((rule) => rule.test(p)), {
    message: `Use at least ${PASSWORD_MIN} characters with a letter and a number.`,
  });

export const emailSchema = z
  .string()
  .trim()
  .min(1, "Enter your email address.")
  .pipe(z.email("Enter a valid email address."));

export const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Enter the 6-digit code from your email.");
