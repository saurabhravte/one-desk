/**
 * Schema drift check for CI (`db:check`):
 *   1. `drizzle-kit check`: migration files and snapshots are consistent.
 *   2. Generating from schema.ts into a copy of drizzle/ produces no new migration.
 * Needs no database connection.
 */
import { spawnSync } from "node:child_process";
import { cpSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";

const root = path.join(__dirname, "..");
// drizzle-kit resolves --out relative to the package ("./" + value), so keep these relative.
const out = "drizzle";
const copyDir = ".drift-check";

function drizzleKit(args: string[]): string {
  // Run drizzle-kit's CLI through node directly: no shell, works the same on Windows.
  // drizzle-kit exports only "." and "./api"; its CLI (bin.cjs) sits next to the main entry.
  const cli = path.join(path.dirname(require.resolve("drizzle-kit")), "bin.cjs");
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: "utf8" });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  if (result.status !== 0) {
    throw new Error(`drizzle-kit ${args.join(" ")} failed:\n${output}`);
  }
  return output;
}

function main() {
  drizzleKit(["check", "--dialect=postgresql", `--out=${out}`]);

  const copy = path.join(root, copyDir);
  rmSync(copy, { recursive: true, force: true });
  try {
    cpSync(path.join(root, out), copy, { recursive: true });
    const before = readdirSync(copy).length;
    drizzleKit([
      "generate",
      "--dialect=postgresql",
      "--schema=./schema.ts",
      `--out=${copyDir}`,
      "--name=drift_check",
    ]);
    const after = readdirSync(copy).length;
    if (after !== before) {
      throw new Error(
        "schema.ts and the migrations differ. Run `pnpm db:generate` and commit the new migration.",
      );
    }
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
  console.log("Schema and migrations are in sync.");
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
