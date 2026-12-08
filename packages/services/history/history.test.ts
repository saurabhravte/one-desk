/** The zod list of history actions and the Postgres enum must never drift (T1.31). */
import { historyActionEnum, historySourceEnum } from "@repo/database/schema";
import { sql, systemDb } from "@repo/database";
import { describe, expect, it } from "vitest";
import { historyActions, historySourceSchema } from "./model";

async function dbEnum(name: string): Promise<string[]> {
  const result = await systemDb.execute<{ v: string }>(
    sql`SELECT unnest(enum_range(NULL::${sql.raw(name)}))::text AS v`,
  );
  return result.rows.map((r) => r.v);
}

describe("history enums", () => {
  it("historyActions matches the drizzle enum and the database enum", async () => {
    expect([...historyActions]).toEqual(historyActionEnum.enumValues);
    expect([...historyActions]).toEqual(await dbEnum("history_action"));
  });

  it("history sources match", async () => {
    expect(historySourceSchema.options).toEqual(historySourceEnum.enumValues);
    expect(historySourceSchema.options).toEqual(await dbEnum("history_source"));
  });
});
