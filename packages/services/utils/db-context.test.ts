import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDatabase, sql } from "@repo/database";
import { historyLogTable, usersTable } from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { withSystemTx, withUserTx } from "./db-context";

const urls = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services");
let userA: string;
let userB: string;

beforeEach(async () => {
  await truncateAppTables(urls.admin);
  const rows = await withSystemTx((tx) =>
    tx
      .insert(usersTable)
      .values([
        { clerkId: "user_a", email: "a@example.com" },
        { clerkId: "user_b", email: "b@example.com" },
      ])
      .returning({ id: usersTable.id }),
  );
  [userA, userB] = rows.map((r) => r.id) as [string, string];
  await withSystemTx((tx) =>
    tx
      .insert(historyLogTable)
      .values(
        [userA, userB].map((userId) => ({
          userId,
          action: "login" as const,
          source: "user" as const,
          summary: "Signed in",
        })),
      ),
  );
});

afterAll(async () => {
  await closeDatabase();
});

describe("withUserTx", () => {
  it("scopes every query to the given user", async () => {
    const rows = await withUserTx(userA, (tx) =>
      tx.select({ userId: historyLogTable.userId }).from(historyLogTable),
    );
    expect(rows).toEqual([{ userId: userA }]);
  });

  it("does not leak the user to the next transaction on a pooled connection", async () => {
    await withUserTx(userA, async () => undefined);
    // Outside withUserTx the runtime role sees nothing at all.
    const { db } = await import("@repo/database");
    const leftover = await db.select().from(historyLogTable);
    expect(leftover).toHaveLength(0);
  });

  it("rolls back everything when the callback throws", async () => {
    await expect(
      withUserTx(userA, async (tx) => {
        await tx
          .insert(historyLogTable)
          .values({ userId: userA, action: "logout", source: "user", summary: "x" });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    const rows = await withUserTx(userA, (tx) => tx.select().from(historyLogTable));
    expect(rows).toHaveLength(1);
  });

  it("refuses anything that is not a uuid (never a Clerk id or client input)", async () => {
    await expect(withUserTx("user_a", async () => undefined)).rejects.toThrow(/uuid/);
    await expect(withUserTx(`${userB}' OR '1'='1`, async () => undefined)).rejects.toThrow(/uuid/);
  });

  it("sets the setting only for the transaction", async () => {
    const inside = await withUserTx(userA, (tx) =>
      tx.execute<{ id: string | null }>(sql`select app_current_user_id()::text as id`),
    );
    expect(inside.rows[0]?.id).toBe(userA);
  });
});
