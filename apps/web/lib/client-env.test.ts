import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The browser bundle carries no server secrets (SECURITY §12). Next.js inlines only
 * NEXT_PUBLIC_* values into client code; this makes sure no page or component even
 * reads another variable. The built JavaScript is checked again in e2e/public.spec.ts.
 */
const ROOT = join(import.meta.dirname, "..");
// Run on the server or at build time only, never shipped to the browser.
const SERVER_ONLY = new Set([
  "env.js", // @t3-oss/env-nextjs keeps its `server` values out of the client
  "next.config.js",
  "lib/security-headers.js",
  "playwright.config.ts",
  "proxy.ts",
]);
const SKIP_DIRS = new Set(["node_modules", ".next", "e2e", "test-results", "public"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return SKIP_DIRS.has(name) ? [] : sourceFiles(path);
    return /\.(tsx?|jsx?|mjs)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("client bundle", () => {
  it("reads only NEXT_PUBLIC_* variables (and NODE_ENV)", () => {
    const offenders: string[] = [];
    const files = sourceFiles(ROOT);
    expect(files.length).toBeGreaterThan(100);
    for (const file of files) {
      const rel = relative(ROOT, file).replaceAll("\\", "/");
      if (SERVER_ONLY.has(rel)) continue;
      for (const [, name] of readFileSync(file, "utf8").matchAll(/process\.env\.([A-Z0-9_]+)/g)) {
        if (!name!.startsWith("NEXT_PUBLIC_") && name !== "NODE_ENV")
          offenders.push(`${rel}: ${name}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
