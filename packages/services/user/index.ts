/**
 * UserService: tenant resolution from a verified Clerk id, profile, last-seen touch,
 * Clerk profile sync (webhooks) and account deletion (ARCHITECTURE §13).
 */
import { and, eq, inArray, isNull, lt, ne, or, sql, systemDb, type Tx } from "@repo/database";
import {
  corsairAccountsTable,
  corsairEntitiesTable,
  corsairEventsTable,
  corsairPermissionsTable,
  userSettingsTable,
  usersTable,
} from "@repo/database/schema";
import { logger } from "@repo/logger";
import { deleteClerkUser, getClerkUser, type ClerkUserProfile } from "../clients/clerk";
import { withSystemTx, withUserTx } from "../utils/db-context";
import { canonicalTimeZone, isValidTimeZone } from "../utils/dates";
import { ConflictError, NotFoundError, ValidationError } from "../utils/errors";
import type { SyncTimeZoneOutput, UserProfile } from "./model";

export type ResolvedUser = { userId: string; role: "user" | "admin" };

/** Tenant resolution is cached per process for 60 s to avoid a DB hit per request. */
const RESOLVE_TTL_MS = 60_000;

function isUniqueViolation(error: unknown, constraint: string): boolean {
  const e = (error as { cause?: unknown })?.cause ?? error;
  return (
    typeof e === "object" &&
    e !== null &&
    "code" in e &&
    e.code === "23505" &&
    "constraint" in e &&
    e.constraint === constraint
  );
}

class UserService {
  private readonly cache = new Map<string, { value: ResolvedUser; expiresAt: number }>();

  /**
   * Verified Clerk id → our user (creating it on first sight). Runs as app_system:
   * the tenant isn't known yet (D45). Never call with an unverified id.
   */
  async resolveFromClerk(clerkId: string): Promise<ResolvedUser> {
    const cached = this.cache.get(clerkId);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const [existing] = await systemDb
      .select({ userId: usersTable.id, role: usersTable.role })
      .from(usersTable)
      .where(eq(usersTable.clerkId, clerkId))
      .limit(1);

    const value = existing ?? (await this.upsertFromClerkProfile(await getClerkUser(clerkId)));
    this.cache.set(clerkId, { value, expiresAt: Date.now() + RESOLVE_TTL_MS });
    return value;
  }

  /** Creates or updates the user row (and default settings) from a Clerk profile. */
  async upsertFromClerkProfile(profile: ClerkUserProfile): Promise<ResolvedUser> {
    try {
      const resolved = await withSystemTx(async (tx) => {
        const [row] = await tx
          .insert(usersTable)
          .values({
            clerkId: profile.clerkId,
            email: profile.email,
            firstName: profile.firstName,
            lastName: profile.lastName,
            imageUrl: profile.imageUrl,
          })
          .onConflictDoUpdate({
            target: usersTable.clerkId,
            set: {
              email: profile.email,
              firstName: profile.firstName,
              lastName: profile.lastName,
              imageUrl: profile.imageUrl,
            },
          })
          .returning({ userId: usersTable.id, role: usersTable.role });
        if (!row) throw new Error("user upsert returned no row");
        await tx.insert(userSettingsTable).values({ userId: row.userId }).onConflictDoNothing();
        return row;
      });
      this.cache.delete(profile.clerkId);
      return resolved;
    } catch (error) {
      if (isUniqueViolation(error, "users_email_unique")) {
        throw new ConflictError(
          "email already linked to another user row",
          "This email is already linked to another OneDesk account. Contact support.",
        );
      }
      throw error;
    }
  }

  async getProfile(userId: string): Promise<UserProfile> {
    const [row] = await withUserTx(userId, (tx) =>
      tx
        .select({
          id: usersTable.id,
          email: usersTable.email,
          firstName: usersTable.firstName,
          lastName: usersTable.lastName,
          imageUrl: usersTable.imageUrl,
          plan: usersTable.plan,
          role: usersTable.role,
        })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .limit(1),
    );
    if (!row) throw new NotFoundError("user");
    return row;
  }

  /** Records that the person was here; at most one write per minute. */
  async touch(userId: string): Promise<void> {
    await withUserTx(userId, (tx) =>
      tx
        .update(usersTable)
        .set({ lastSeenAt: sql`now()` })
        .where(
          and(
            eq(usersTable.id, userId),
            or(
              isNull(usersTable.lastSeenAt),
              lt(usersTable.lastSeenAt, sql`now() - interval '1 minute'`),
            ),
          ),
        ),
    );
  }

  /** Hides the dashboard's setup checklist on every device (T2.8, DESIGN §10 "Dismissible"). */
  async dismissChecklist(userId: string): Promise<void> {
    await withUserTx(userId, (tx) =>
      tx
        .update(userSettingsTable)
        .set({
          onboarding: sql`${userSettingsTable.onboarding} || '{"checklistDismissed": true}'::jsonb`,
        })
        .where(eq(userSettingsTable.userId, userId)),
    );
  }

  /**
   * Stores the browser's time zone so greetings, "today" and times match where the
   * person is (ARCHITECTURE §17: server-authoritative once stored). Writes only when it
   * differs. Phase 7 adds a manual choice in Settings, which turns this off (T7.5).
   */
  async syncTimeZone(userId: string, reported: string): Promise<SyncTimeZoneOutput> {
    if (!isValidTimeZone(reported)) throw new ValidationError(`invalid time zone: ${reported}`);
    const timeZone = canonicalTimeZone(reported);
    const updated = await withUserTx(userId, (tx) =>
      tx
        .update(userSettingsTable)
        .set({ timezone: timeZone })
        .where(
          and(
            eq(userSettingsTable.userId, userId),
            ne(userSettingsTable.timezone, timeZone),
            // A zone chosen in Settings wins over the browser's (D64).
            eq(userSettingsTable.timezoneAuto, true),
          ),
        )
        .returning({ timezone: userSettingsTable.timezone }),
    );
    return { timeZone, changed: updated.length > 0 };
  }

  /**
   * Deletes everything we hold for the user, then the Clerk user (§10.5):
   * one app_system transaction removes the Corsair rows (no FK to users) and the user
   * row (everything else cascades); Clerk is called after commit.
   */
  async deleteAccount(userId: string, clerkId: string): Promise<void> {
    await withSystemTx((tx) => this.deleteUserData(tx, userId));
    this.cache.delete(clerkId);
    try {
      await deleteClerkUser(clerkId);
    } catch (error) {
      // Our data is already gone; a leftover Clerk user signs in to an empty account.
      logger.error("Clerk user deletion failed after account deletion", { err: error });
    }
  }

  /** `user.deleted` webhook: Clerk already removed the user. Idempotent. */
  async deleteByClerkId(clerkId: string): Promise<{ deleted: boolean }> {
    this.cache.delete(clerkId);
    return withSystemTx(async (tx) => {
      const [row] = await tx
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.clerkId, clerkId))
        .limit(1);
      if (!row) return { deleted: false };
      await this.deleteUserData(tx, row.id);
      return { deleted: true };
    });
  }

  /** Internal id for a Clerk id, without creating anything (webhooks). */
  async findIdByClerkId(clerkId: string): Promise<string | null> {
    const [row] = await systemDb
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.clerkId, clerkId))
      .limit(1);
    return row?.id ?? null;
  }

  private async deleteUserData(tx: Tx, userId: string): Promise<void> {
    const accountIds = tx
      .select({ id: corsairAccountsTable.id })
      .from(corsairAccountsTable)
      .where(eq(corsairAccountsTable.tenantId, userId));
    await tx.delete(corsairPermissionsTable).where(eq(corsairPermissionsTable.tenantId, userId));
    await tx.delete(corsairEventsTable).where(inArray(corsairEventsTable.accountId, accountIds));
    await tx
      .delete(corsairEntitiesTable)
      .where(inArray(corsairEntitiesTable.accountId, accountIds));
    await tx.delete(corsairAccountsTable).where(eq(corsairAccountsTable.tenantId, userId));
    // Feature requests are anonymised and vote counts recomputed here once that
    // module exists (T7.4). Everything else cascades from users.
    await tx.delete(usersTable).where(eq(usersTable.id, userId));
  }
}

export default UserService;
