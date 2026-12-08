/**
 * Dev/CI seed (idempotent): global config and reference data.
 *   - quotes (seed/quotes.json)
 * Later phases add plan_limits and ai_provider_catalog here.
 * Runs as app_system (DATABASE_SYSTEM_URL).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { closeDatabase, systemDb } from "../index";
import { quotesTable } from "../schema";

const quotesFile = z.array(
  z.object({ text: z.string().min(10).max(280), author: z.string().min(1) }),
);

export async function seed(): Promise<{ quotes: number }> {
  const raw: unknown = JSON.parse(
    await readFile(path.join(__dirname, "..", "seed", "quotes.json"), "utf8"),
  );
  const quotes = quotesFile.parse(raw);
  const inserted = await systemDb
    .insert(quotesTable)
    .values(quotes)
    .onConflictDoNothing({ target: quotesTable.text })
    .returning({ id: quotesTable.id });
  return { quotes: inserted.length };
}

if (require.main === module) {
  seed()
    .then(({ quotes }) => console.log(`Seed done: ${quotes} new quotes.`))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    })
    .finally(() => closeDatabase());
}
