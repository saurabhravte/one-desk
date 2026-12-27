/**
 * Account deletion (ARCHITECTURE §13, T1.27): one transaction removes everything,
 * including Corsair rows that have no FK to users; other people's data is untouched;
 * Clerk is called after commit and its failure does not bring data back.
 */
import { eq, systemDb } from "@repo/database";
import {
  corsairAccountsTable,
  corsairEntitiesTable,
  corsairEventsTable,
  corsairIntegrationsTable,
  corsairPermissionsTable,
  historyLogTable,
  userSettingsTable,
  usersTable,
} from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import HistoryService from "../history";
import { withSystemTx } from "../utils/db-context";
import UserService from "./index";

// vi.mock is hoisted above the imports: UserService gets the mocked Clerk call.
const clerk = vi.hoisted(() => ({ deleteClerkUser: vi.fn(async (_id: string) => undefined) }));
vi.mock("../clients/clerk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../clients/clerk")>()),
  deleteClerkUser: clerk.deleteClerkUser,
}));

const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services").admin;
const users = new UserService();
const history = new HistoryService();

async function seedUser(clerkId: string): Promise<string> {
  const { userId } = await users.upsertFromClerkProfile({
    clerkId,
    email: `${clerkId}@example.test`,
    firstName: null,
    lastName: null,
    imageUrl: null,
  });
  await withSystemTx((tx) =>
    history.log(tx, userId, { action: "login", source: "user", summary: "Signed in" }),
  );
  await systemDb
    .insert(corsairIntegrationsTable)
    .values({ id: "int_gmail", name: "gmail" })
    .onConflictDoNothing();
  const accountId = `acc_${clerkId}`;
  await systemDb
    .insert(corsairAccountsTable)
    .values({ id: accountId, tenantId: userId, integrationId: "int_gmail" });
  await systemDb.insert(corsairEntitiesTable).values({
    id: `ent_${clerkId}`,
    accountId,
    entityId: "m1",
    entityType: "message",
    version: "1",
  });
  await systemDb
    .insert(corsairEventsTable)
    .values({ id: `evt_${clerkId}`, accountId, eventType: "message.new" });
  await systemDb.insert(corsairPermissionsTable).values({
    id: `perm_${clerkId}`,
    token: `tok_${clerkId}`,
    plugin: "gmail",
    endpoint: "messages.send",
    args: "{}",
    tenantId: userId,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  return userId;
}

async function counts(userId: string) {
  return {
    users: (await systemDb.select().from(usersTable).where(eq(usersTable.id, userId))).length,
    settings: (
      await systemDb.select().from(userSettingsTable).where(eq(userSettingsTable.userId, userId))
    ).length,
    history: (
      await systemDb.select().from(historyLogTable).where(eq(historyLogTable.userId, userId))
    ).length,
    accounts: (
      await systemDb
        .select()
        .from(corsairAccountsTable)
        .where(eq(corsairAccountsTable.tenantId, userId))
    ).length,
    permissions: (
      await systemDb
        .select()
        .from(corsairPermissionsTable)
        .where(eq(corsairPermissionsTable.tenantId, userId))
    ).length,
  };
}

// Leave nothing behind: the bare "int_gmail" row above would stop the real Corsair
// client in a later file from setting Gmail up.
afterAll(async () => {
  await truncateAppTables(adminUrl);
});

beforeEach(async () => {
  await truncateAppTables(adminUrl);
  clerk.deleteClerkUser.mockReset();
  clerk.deleteClerkUser.mockResolvedValue(undefined);
});

describe("UserService.deleteAccount", () => {
  it("removes all of the user's rows, Corsair included, and leaves others alone", async () => {
    const mine = await seedUser("user_me");
    const theirs = await seedUser("user_them");
    expect(await counts(mine)).toMatchObject({
      users: 1,
      settings: 1,
      history: 1,
      accounts: 1,
      permissions: 1,
    });

    await users.deleteAccount(mine, "user_me");

    expect(await counts(mine)).toMatchObject({
      users: 0,
      settings: 0,
      history: 0,
      accounts: 0,
      permissions: 0,
    });
    expect(
      await systemDb
        .select()
        .from(corsairEntitiesTable)
        .where(eq(corsairEntitiesTable.accountId, "acc_user_me")),
    ).toHaveLength(0);
    expect(
      await systemDb
        .select()
        .from(corsairEventsTable)
        .where(eq(corsairEventsTable.accountId, "acc_user_me")),
    ).toHaveLength(0);

    expect(await counts(theirs)).toMatchObject({
      users: 1,
      settings: 1,
      history: 1,
      accounts: 1,
      permissions: 1,
    });
    expect(await systemDb.select().from(corsairEntitiesTable)).toHaveLength(1);
    expect(clerk.deleteClerkUser).toHaveBeenCalledExactlyOnceWith("user_me");
  });

  it("keeps the deletion when Clerk fails afterwards", async () => {
    const mine = await seedUser("user_me");
    clerk.deleteClerkUser.mockRejectedValueOnce(new Error("clerk down"));
    await expect(users.deleteAccount(mine, "user_me")).resolves.toBeUndefined();
    expect((await counts(mine)).users).toBe(0);
  });

  it("deleteByClerkId is idempotent", async () => {
    await seedUser("user_me");
    await expect(users.deleteByClerkId("user_me")).resolves.toEqual({ deleted: true });
    await expect(users.deleteByClerkId("user_me")).resolves.toEqual({ deleted: false });
  });
});
