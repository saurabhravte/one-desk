/**
 * OneDesk colour tokens (DESIGN §2): the single source of truth as data.
 * `app/globals.css` writes the same values as CSS variables; `contrast.test.ts`
 * checks both that they match and that every text/background pair is readable.
 * A future mobile theme mirrors this file (ARCHITECTURE §17).
 */

export type Mode = "light" | "dark";

/** §2.1 raw palette. */
export const palette = {
  light: {
    bg: "#F7F0E6",
    surface: "#FFF9F1",
    text: "#2A1A14",
    // DESIGN had #7A6A5E; darkened a touch so it also passes 4.5:1 on muted and hover fills.
    muted: "#746559",
    primary: "#C9521A",
    primaryStrong: "#B94B18",
    secondary: "#5A3524",
    secondaryText: "#5A3524",
    accent: "#5B6F8C",
  },
  dark: {
    bg: "#1C110D",
    surface: "#2A1A14",
    text: "#F3EBE0",
    muted: "#B8A99A",
    primary: "#F07A35",
    primaryStrong: "#F07A35",
    secondary: "#8A5239",
    // DESIGN had #B36B4A (4.07:1 on cards); a touch lighter passes on cards and page.
    secondaryText: "#B87454",
    accent: "#8FA3BF",
  },
} as const satisfies Record<Mode, Record<string, `#${string}`>>;

/** Share of steel blue mixed into the surface for hover/selected fills (`--accent`). */
export const accentFillShare = { light: 0.12, dark: 0.16 } as const satisfies Record<Mode, number>;

/** §2.3 values that are not raw palette entries. */
export const extras = {
  light: {
    mutedFill: "#EFE5D8",
    border: "#E3D5C4",
    // Inputs need 3:1 against the page (WCAG 1.4.11); dividers keep the softer border.
    input: "#97887B",
    onPrimary: "#FFF9F1",
    onSecondary: "#FFF9F1",
    destructive: "#B3261E",
    onDestructive: "#FFF9F1",
  },
  dark: {
    mutedFill: "#33221B",
    border: "#3D2A21",
    input: "#78675B",
    onPrimary: "#1C110D",
    onSecondary: "#F3EBE0",
    destructive: "#F2B8B5",
    onDestructive: "#601410",
  },
} as const satisfies Record<Mode, Record<string, `#${string}`>>;

/** §2.3 chart series, in order (`--chart-1` … `--chart-5`). */
export const chart = {
  light: ["#C9521A", "#5A3524", "#5B6F8C", "#7A6A5E", "#E3A27A"],
  dark: ["#F07A35", "#B36B4A", "#8FA3BF", "#B8A99A", "#F5B98F"],
} as const satisfies Record<Mode, readonly `#${string}`[]>;

/** The CSS custom properties globals.css must define for each mode, with their values. */
export function cssVariables(mode: Mode): Record<string, string> {
  const p = palette[mode];
  const e = extras[mode];
  return {
    "--od-bg": p.bg,
    "--od-surface": p.surface,
    "--od-text": p.text,
    "--od-muted": p.muted,
    "--od-primary": p.primary,
    "--od-primary-strong": p.primaryStrong,
    "--od-secondary": p.secondary,
    "--od-secondary-text": p.secondaryText,
    "--od-accent": p.accent,
    "--muted": e.mutedFill,
    "--border": e.border,
    "--input": e.input,
    "--primary-foreground": e.onPrimary,
    "--secondary-foreground": e.onSecondary,
    "--destructive": e.destructive,
    "--destructive-foreground": e.onDestructive,
    ...Object.fromEntries(chart[mode].map((value, i) => [`--chart-${i + 1}`, value])),
  };
}