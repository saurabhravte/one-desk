/**
 * Colour accessibility (DESIGN §2.2, T1.8). Reads app/globals.css itself, resolves
 * var() and color-mix(), and checks every pair the components actually draw:
 * text ≥ 4.5:1 (WCAG 1.4.3); focus rings, input borders, icons, chart dots and large
 * text ≥ 3:1
 * (WCAG 1.4.11 / 1.4.3 large). Also: the CSS matches lib/theme/tokens.ts, and no
 * component hard-codes a colour.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { cssVariables, type Mode } from "./tokens";

const WEB_ROOT = process.cwd();
const css = readFileSync(join(WEB_ROOT, "app/globals.css"), "utf8");

type Rgb = [number, number, number];

/** Custom properties per mode, applying rule blocks in source order like the cascade. */
function variablesFor(mode: Mode): Map<string, string> {
  const vars = new Map<string, string>();
  const blocks = css.matchAll(/(^|\n)([^{}@/]+?)\s*\{([^{}]*)\}/g);
  for (const [, , rawSelector, body] of blocks) {
    const selectors = rawSelector!.split(",").map((s) => s.trim());
    const applies = selectors.includes(":root") || (mode === "dark" && selectors.includes(".dark"));
    if (!applies) continue;
    for (const [, name, value] of body!.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g))
      vars.set(name!, value!.trim());
  }
  return vars;
}

function hex(value: string): Rgb {
  const m = /^#([0-9a-f]{6})$/i.exec(value);
  if (!m) throw new Error(`Not a 6-digit hex colour: ${value}`);
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Resolves a variable to sRGB: hex, var(), or color-mix(in srgb, A p%, B). */
function resolve(vars: Map<string, string>, name: string, depth = 0): Rgb {
  if (depth > 10) throw new Error(`var() loop at ${name}`);
  const value = vars.get(name);
  if (!value) throw new Error(`${name} is not defined`);
  return resolveValue(vars, value, depth);
}

function resolveValue(vars: Map<string, string>, value: string, depth: number): Rgb {
  const v = value.trim();
  if (v.startsWith("#")) return hex(v);
  const ref = /^var\((--[\w-]+)\)$/.exec(v);
  if (ref) return resolve(vars, ref[1]!, depth + 1);
  const mix = /^color-mix\(in srgb,\s*(.+?)\s+([\d.]+)%,\s*(.+)\)$/.exec(v);
  if (mix) {
    const a = resolveValue(vars, mix[1]!, depth + 1);
    const b = resolveValue(vars, mix[3]!, depth + 1);
    const p = Number(mix[2]) / 100;
    return a.map((c, i) => Math.round(c * p + b[i]! * (1 - p))) as Rgb;
  }
  throw new Error(`Can't resolve colour value: ${v}`);
}

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** [foreground, background, minimum ratio, where it shows up] */
const PAIRS: [string, string, number, string][] = [
  ["--foreground", "--background", 4.5, "body text"],
  ["--card-foreground", "--card", 4.5, "text on cards"],
  ["--popover-foreground", "--popover", 4.5, "menus, popovers"],
  ["--muted-foreground", "--background", 4.5, "secondary text"],
  ["--muted-foreground", "--card", 4.5, "secondary text on cards"],
  ["--muted-foreground", "--muted", 4.5, "inactive tabs, muted fills"],
  ["--muted-foreground", "--accent", 4.5, "secondary text in hovered rows"],
  ["--accent-foreground", "--accent", 4.5, "hovered / selected items"],
  ["--primary-foreground", "--primary", 4.5, "primary button label"],
  ["--primary-strong", "--background", 4.5, "orange links and text"],
  ["--primary-strong", "--card", 4.5, "orange text on cards"],
  ["--secondary-foreground", "--secondary", 4.5, "secondary button label"],
  ["--secondary-text", "--background", 4.5, "dimmed text"],
  ["--secondary-text", "--card", 4.5, "dimmed text on cards"],
  ["--highlight", "--background", 4.5, "violet text"],
  ["--highlight", "--card", 4.5, "violet text on cards (Important)"],
  ["--success", "--background", 4.5, "up-change text"],
  ["--success", "--card", 4.5, "up-change text on cards"],
  ["--destructive", "--background", 4.5, "error / down-change text"],
  ["--destructive", "--card", 4.5, "error text in alerts"],
  ["--destructive-foreground", "--destructive", 4.5, "Delete / Disconnect button label"],
  ["--primary-strong", "--chip-primary", 3, "orange icon in its chip"],
  ["--highlight", "--chip-highlight", 3, "violet icon in its chip"],
  ["--sidebar-foreground", "--sidebar", 4.5, "sidebar text"],
  ["--muted-foreground", "--sidebar", 4.5, "sidebar group labels"],
  ["--sidebar-primary-foreground", "--sidebar-primary", 4.5, "active nav item"],
  ["--sidebar-accent-foreground", "--sidebar-accent", 4.5, "hovered nav item"],
  ["--muted-foreground", "--sidebar-accent", 4.5, "secondary text in a hovered nav item"],
  ["--ring", "--background", 3, "focus ring"],
  ["--ring", "--card", 3, "focus ring on cards"],
  ["--input", "--background", 3, "input border"],
  ["--input", "--card", 3, "input border on cards"],
  ["--brand", "--card", 3, "brand orange: logo, charts, large text only"],
  ["--chart-1", "--card", 3, "orange chart dots"],
  ["--chart-2", "--card", 3, "violet chart dots"],
];

describe.each(["light", "dark"] as const)("%s theme", (mode) => {
  const vars = variablesFor(mode);

  it.each(PAIRS)("%s on %s ≥ %d:1 (%s)", (fg, bg, min) => {
    const ratio = contrast(resolve(vars, fg), resolve(vars, bg));
    expect(Number(ratio.toFixed(2))).toBeGreaterThanOrEqual(min);
  });

  it("matches lib/theme/tokens.ts", () => {
    for (const [name, value] of Object.entries(cssVariables(mode))) {
      expect(resolve(vars, name), name).toEqual(hex(value));
    }
  });
});

describe("components", () => {
  const PALETTE_CLASS =
    /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|shadow|divide|decoration|caret|accent)-(?:white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:-\d+)?\b/g;
  // Matches like [stroke='#ccc'] select Recharts' own defaults; they don't set a colour.
  const ATTRIBUTE_SELECTOR = /\[[\w-]+='#[0-9a-f]{3,8}'\]/gi;
  const HEX = /#[0-9a-f]{3,8}\b/gi;

  function sourceFiles(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) sourceFiles(full, out);
      else if (
        /\.tsx?$/.test(name) &&
        !/\.test\.tsx?$/.test(name) &&
        !full.endsWith(join("theme", "tokens.ts")) &&
        // Brand logos from SVGL keep their makers' own colours (DESIGN §2).
        !full.includes(join("components", "ui", "svgs"))
      ) {
        out.push(full);
      }
    }
    return out;
  }

  it("use tokens, never hard-coded colours (DESIGN §2)", () => {
    const offenders: string[] = [];
    for (const dir of ["app", "components", "hooks", "lib", "providers"]) {
      for (const file of sourceFiles(join(WEB_ROOT, dir))) {
        const text = readFileSync(file, "utf8").replace(ATTRIBUTE_SELECTOR, "");
        for (const m of [...text.matchAll(PALETTE_CLASS), ...text.matchAll(HEX)]) {
          offenders.push(`${relative(WEB_ROOT, file)}: ${m[0]}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
