import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDatabase } from "./index";
import { testDatabaseUrls, truncateAppTables } from "./testing";

const urls = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_database");

async function connect(url: string): Promise<Client> {
  const client = new Client({ connectionString: url });
  await client.connect();
  return client;
}

/** Runs `fn` as app_user inside a transaction scoped to `userId` (what withUserTx does). */
async function asUser<T>(client: Client, userId: string | null, fn: () => Promise<T>): Promise<T> {
  await client.query("BEGIN");
  try {
    if (userId) await client.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    const result = await fn();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

let system: Client;
let user: Client;
let userA: string;
let userB: string;

beforeAll(async () => {
  system = await connect(urls.system);
  user = await connect(urls.user);
});

afterAll(async () => {
  await system.end();
  await user.end();
  await closeDatabase();
});

beforeEach(async () => {
  await truncateAppTables(urls.admin);
  const insert = `INSERT INTO users (clerk_id, email, first_name) VALUES ($1, $2, $3) RETURNING id`;
  userA = (await system.query(insert, ["user_a", "a@example.com", "Ann"])).rows[0].id;
  userB = (await system.query(insert, ["user_b", "b@example.com", "Bob"])).rows[0].id;
  for (const id of [userA, userB]) {
    await system.query("INSERT INTO user_settings (user_id) VALUES ($1)", [id]);
    await system.query(
      "INSERT INTO history_log (user_id, action, source, summary) VALUES ($1, 'login', 'user', 'Signed in')",
      [id],
    );
  }
});

describe("row-level security", () => {
  it("is enabled AND forced, with an app_user policy, on every table app_user can reach that has user data", async () => {
    const { rows } = await system.query<{
      table: string;
      rls: boolean;
      forced: boolean;
      policies: number;
    }>(`
      SELECT c.relname AS table, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
             (SELECT count(*)::int FROM pg_policies p
               WHERE p.tablename = c.relname AND 'app_user' = ANY (p.roles)) AS policies
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
      WHERE c.relkind = 'r'
        AND has_table_privilege('app_user', c.oid, 'SELECT')
        AND (c.relname = 'users' OR EXISTS (
              SELECT 1 FROM information_schema.columns col
              WHERE col.table_schema = 'public' AND col.table_name = c.relname
                AND col.column_name = 'user_id'))
      ORDER BY 1`);
    expect(rows.map((r) => r.table)).toEqual(["history_log", "user_settings", "users"]);
    for (const row of rows) {
      expect(row, row.table).toMatchObject({ rls: true, forced: true });
      expect(row.policies, row.table).toBeGreaterThan(0);
    }
  });

  it("shows app_user only the current user's rows", async () => {
    await asUser(user, userA, async () => {
      for (const table of ["user_settings", "history_log"]) {
        const { rows } = await user.query(`SELECT user_id FROM ${table}`);
        expect(rows, table).toEqual([{ user_id: userA }]);
      }
      const users = await user.query("SELECT id FROM users");
      expect(users.rows).toEqual([{ id: userA }]);
    });
  });

  it("returns nothing when no user is set, including on a reused pooled session", async () => {
    await asUser(user, userA, async () => undefined);
    // The transaction-local setting is now '' on this session, not NULL.
    for (const table of ["users", "user_settings", "history_log"]) {
      const { rows } = await user.query(`SELECT 1 FROM ${table}`);
      expect(rows, table).toHaveLength(0);
    }
  });

  it("blocks writing rows for another user", async () => {
    await expect(
      asUser(user, userA, () =>
        user.query(
          "INSERT INTO history_log (user_id, action, source, summary) VALUES ($1, 'login', 'user', 'x')",
          [userB],
        ),
      ),
    ).rejects.toThrow(/row-level security/);

    const updated = await asUser(user, userA, () =>
      user.query("UPDATE users SET last_seen_at = now() WHERE id = $1", [userB]),
    );
    expect(updated.rowCount).toBe(0);
  });

  it("does not let app_user change plan, role or email, even on its own row", async () => {
    for (const column of ["plan = 'pro'", "role = 'admin'", "email = 'x@example.com'"]) {
      await expect(
        asUser(user, userA, () => user.query(`UPDATE users SET ${column} WHERE id = $1`, [userA])),
        column,
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("keeps app_user away from system-only and Corsair tables", async () => {
    for (const table of ["webhook_events", "corsair_accounts", "corsair_permissions"]) {
      await expect(
        asUser(user, userA, () => user.query(`SELECT 1 FROM ${table}`)),
        table,
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("lets app_system see every user (BYPASSRLS)", async () => {
    const { rows } = await system.query("SELECT count(*)::int AS n FROM history_log");
    expect(rows[0].n).toBe(2);
  });
});

describe("schema housekeeping", () => {
  it("maintains updated_at with the set_updated_at trigger", async () => {
    const before = (await system.query("SELECT updated_at FROM users WHERE id = $1", [userA]))
      .rows[0].updated_at as Date;
    await new Promise((resolve) => setTimeout(resolve, 10));
    await system.query("UPDATE users SET first_name = 'Anna' WHERE id = $1", [userA]);
    const after = (await system.query("SELECT updated_at FROM users WHERE id = $1", [userA]))
      .rows[0].updated_at as Date;
    expect(after.getTime()).toBeGreaterThan(before.getTime());
  });

  it("gives every user an opaque base64url webhook token", async () => {
    const { rows } = await system.query("SELECT webhook_token FROM users");
    for (const { webhook_token } of rows) {
      expect(webhook_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    }
  });

  it("deletes a user's settings and history with the user (ON DELETE CASCADE)", async () => {
    await system.query("DELETE FROM users WHERE id = $1", [userA]);
    for (const table of ["user_settings", "history_log"]) {
      const { rows } = await system.query(
        `SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`,
        [userA],
      );
      expect(rows[0].n, table).toBe(0);
    }
  });

  it("has pgvector 0.8 or newer", async () => {
    const { rows } = await system.query(
      "SELECT extversion FROM pg_extension WHERE extname = 'vector'",
    );
    const [major, minor] = String(rows[0].extversion).split(".").map(Number);
    expect((major ?? 0) * 100 + (minor ?? 0)).toBeGreaterThanOrEqual(8);
  });
});
