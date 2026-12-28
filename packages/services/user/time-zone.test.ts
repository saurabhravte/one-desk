/** Browser time-zone sync (T1.28b): validated, stored only when it differs. */
import { eq, systemDb } from "@repo/database";
import { userSettingsTable } from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { beforeEach, describe, expect, it } from "vitest";
import { ValidationError } from "../utils/errors";
import UserService from "./index";
import { syncTimeZoneInputSchema } from "./model";

const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services").admin;
const users = new UserService();

async function zoneOf(userId: string) {
  const [row] = await systemDb
    .select()
    .from(userSettingsTable)
    .where(eq(userSettingsTable.userId, userId));
  return row?.timezone;
}

beforeEach(async () => {
  await truncateAppTables(adminUrl);
});

describe("UserService.syncTimeZone", () => {
  it("stores a new zone once, then reports no change", async () => {
    const { userId } = await users.upsertFromClerkProfile({
      clerkId: "user_tz",
      email: "tz@example.test",
      firstName: null,
      lastName: null,
      imageUrl: null,
    });
    expect(await zoneOf(userId)).toBe("UTC");
    expect(await users.syncTimeZone(userId, "Asia/Kolkata")).toEqual({
      timeZone: "Asia/Kolkata",
      changed: true,
    });
    expect(await zoneOf(userId)).toBe("Asia/Kolkata");
    expect(await users.syncTimeZone(userId, "Asia/Kolkata")).toEqual({
      timeZone: "Asia/Kolkata",
      changed: false,
    });
  });

  it("stores an old zone name under its current name, which every Postgres knows", async () => {
    const { userId } = await users.upsertFromClerkProfile({
      clerkId: "user_tz_legacy",
      email: "tz-legacy@example.test",
      firstName: null,
      lastName: null,
      imageUrl: null,
    });
    // Chrome on Windows reports India as "Asia/Calcutta".
    expect(await users.syncTimeZone(userId, "Asia/Calcutta")).toEqual({
      timeZone: "Asia/Kolkata",
      changed: true,
    });
    expect(await zoneOf(userId)).toBe("Asia/Kolkata");
    expect(await users.syncTimeZone(userId, "Asia/Calcutta")).toEqual({
      timeZone: "Asia/Kolkata",
      changed: false,
    });
  });

  it("refuses names that aren't time zones", async () => {
    await expect(
      users.syncTimeZone("00000000-0000-4000-8000-000000000000", "Mars/Olympus"),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(syncTimeZoneInputSchema.safeParse({ timeZone: "Mars/Olympus" }).success).toBe(false);
    expect(syncTimeZoneInputSchema.safeParse({ timeZone: "Europe/Berlin" }).success).toBe(true);
  });
});
