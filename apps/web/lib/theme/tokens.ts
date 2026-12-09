/**
 * OneDesk colour tokens (DESIGN §2, palette v2 "reference B": neutral greys, white
 * cards, orange as the main accent, violet as the second). The single source of
 * truth as data: `app/globals.css` writes the same values as CSS variables, and
 * `contrast.test.ts` checks that they match and that every pair is readable.
 * A future mobile theme mirrors this file (ARCHITECTURE §17).
 */

export type Mode = "light" | "dark";

/** §2.1 raw palette. */
export const palette = {
  light: {
    bg: "#F6F6F5",
    surface: "#FFFFFF",
    sidebar: "#F6F6F5",
    text: "#18181B",
    muted: "#6B6B72",
    /** Brand orange: logo, charts, frames, large text only (3:1 on white). */
    primary: "#F26B1D",
    /** Orange for buttons, links and normal-size text (4.5:1+). */
    primaryStrong: "#C2410C",
    /** Neutral fill for secondary buttons. */
    secondary: "#F1F1EF",
    secondaryText: "#52525B",
    /** Violet: focus rings, second chart series, "Important". */
    highlight: "#6D28D9",
    /** Green for "up" changes (always with an arrow and a sign, never colour alone). */
    success: "#15803D",
  },
  dark: {
    bg: "#0E0E10",
    surface: "#18181B",
    sidebar: "#131316",
    text: "#F4F4F5",
    muted: "#A1A1AA",
    primary: "#FB7A3C",
    primaryStrong: "#FB8A4A",
    secondary: "#202024",
    secondaryText: "#D4D4D8",
    highlight: "#A78BFA",
    success: "#4ADE80",
  },
} as const satisfies Record<Mode, Record<string, `#${string}`>>;

/** §2.3 values that are not raw palette entries. */
export const extras = {
  light: {
    mutedFill: "#F1F1EF",
    sidebarAccent: "#EEEEEC",
    border: "#E8E8E6",
    // Inputs need 3:1 against the page (WCAG 1.4.11); dividers keep the softer border.
    input: "#88888F",
    onPrimary: "#FFFFFF",
    destructive: "#C81E1E",
    onDestructive: "#FFFFFF",
  },
  dark: {
    mutedFill: "#202024",
    sidebarAccent: "#26262A",
    border: "#2A2A2E",
    input: "#6B6B74",
    onPrimary: "#1A0B03",
    destructive: "#F87171",
    onDestructive: "#1F0606",
  },
} as const satisfies Record<Mode, Record<string, `#${string}`>>;

/**
 * §2.3 chart colours, in order (`--chart-1` … `--chart-5`): orange, violet, green,
 * yellow, and the faded dot for empty or future values.
 */
export const chart = {
  light: ["#F26B1D", "#7C3AED", "#22C55E", "#EAB308", "#E4E4E7"],
  dark: ["#FB7A3C", "#A78BFA", "#4ADE80", "#FACC15", "#34343A"],
} as const satisfies Record<Mode, readonly `#${string}`[]>;

/** The CSS custom properties globals.css must define for each mode, with their values. */
export function cssVariables(mode: Mode): Record<string, string> {
  const p = palette[mode];
  const e = extras[mode];
  return {
    "--od-bg": p.bg,
    "--od-surface": p.surface,
    "--od-sidebar": p.sidebar,
    "--od-text": p.text,
    "--od-muted": p.muted,
    "--od-primary": p.primary,
    "--od-primary-strong": p.primaryStrong,
    "--od-secondary": p.secondary,
    "--od-secondary-text": p.secondaryText,
    "--od-highlight": p.highlight,
    "--od-success": p.success,
    "--muted": e.mutedFill,
    "--sidebar-accent": e.sidebarAccent,
    "--border": e.border,
    "--input": e.input,
    "--primary-foreground": e.onPrimary,
    "--destructive": e.destructive,
    "--destructive-foreground": e.onDestructive,
    ...Object.fromEntries(chart[mode].map((value, i) => [`--chart-${i + 1}`, value])),
  };
}
