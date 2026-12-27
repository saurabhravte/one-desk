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
const sessions: Record<string, string> = {};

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
    const { rows: account } = await system.query(
      "INSERT INTO connected_accounts (user_id, provider, status) VALUES ($1, 'gmail', 'connected') RETURNING id",
      [id],
    );
    const { rows: email } = await system.query(
      `INSERT INTO emails (user_id, connected_account_id, external_id, thread_id, subject, received_at)
       VALUES ($1, $2, $3, $3, 'Quarterly numbers', now()) RETURNING id`,
      [id, account[0].id, `msg_${id.slice(0, 8)}`],
    );
    await system.query(
      "INSERT INTO email_priority (email_id, user_id, level, source) VALUES ($1, $2, 'urgent', 'ai')",
      [email[0].id, id],
    );
    await system.query(
      `INSERT INTO scheduled_actions (user_id, kind, payload, run_at)
       VALUES ($1, 'send_email', '{"draftId":"r1","uploadIds":[],"subject":"Hi","recipients":[]}', now())`,
      [id],
    );
    const { rows: calendar } = await system.query(
      "INSERT INTO connected_accounts (user_id, provider, status) VALUES ($1, 'google_calendar', 'connected') RETURNING id",
      [id],
    );
    await system.query(
      `INSERT INTO calendar_events (user_id, connected_account_id, external_id, title, start_at, end_at)
       VALUES ($1, $2, $3, 'Standup', now(), now() + interval '30 minutes')`,
      [id, calendar[0].id, `evt_${id.slice(0, 8)}`],
    );
    await system.query(
      "INSERT INTO mail_uploads (user_id, filename, mime_type, size, data) VALUES ($1, 'a.txt', 'text/plain', 2, 'hi'::bytea)",
      [id],
    );
    await system.query(
      `INSERT INTO ai_keys (user_id, provider, ciphertext, iv, auth_tag, key_version, last4)
       VALUES ($1, 'openai', '\\x00', decode(repeat('00', 12), 'hex'), decode(repeat('00', 16), 'hex'), 1, 'abcd')`,
      [id],
    );
    await system.query(
      "INSERT INTO ai_usage (user_id, day, metric, count) VALUES ($1, '2026-12-25', 'chat', 3)",
      [id],
    );
    const session = await system.query<{ id: string }>(
      "INSERT INTO agent_sessions (user_id, title) VALUES ($1, 'Plan the week') RETURNING id",
      [id],
    );
    sessions[id] = session.rows[0]!.id;
    await system.query(
      "INSERT INTO agent_messages (session_id, user_id, role, content) VALUES ($1, $2, 'user', 'hi')",
      [session.rows[0]!.id, id],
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
    expect(rows.map((r) => r.table)).toEqual([
      "agent_messages",
      "agent_sessions",
      "ai_keys",
      "ai_usage",
      "calendar_events",
      "connected_accounts",
      "email_priority",
      "emails",
      "embeddings",
      "feature_requests",
      "feature_votes",
      "history_log",
      "mail_uploads",
      "payments",
      "scheduled_actions",
      "subscriptions",
      "user_settings",
      "users",
    ]);
    for (const row of rows) {
      expect(row, row.table).toMatchObject({ rls: true, forced: true });
      expect(row.policies, row.table).toBeGreaterThan(0);
    }
  });

  it("shows app_user only the current user's rows", async () => {
    await asUser(user, userA, async () => {
      for (const table of [
        "user_settings",
        "history_log",
        "connected_accounts",
        "emails",
        "email_priority",
        "scheduled_actions",
        "mail_uploads",
        "calendar_events",
        "ai_keys",
        "ai_usage",
        "agent_sessions",
        "agent_messages",
      ]) {
        const { rows } = await user.query(`SELECT DISTINCT user_id FROM ${table}`);
        expect(rows, table).toEqual([{ user_id: userA }]);
      }
      const users = await user.query("SELECT id FROM users");
      expect(users.rows).toEqual([{ id: userA }]);
    });
  });

  it("returns nothing when no user is set, including on a reused pooled session", async () => {
    await asUser(user, userA, async () => undefined);
    // The transaction-local setting is now '' on this session, not NULL.
    for (const table of [
      "users",
      "user_settings",
      "history_log",
      "connected_accounts",
      "emails",
      "email_priority",
      "scheduled_actions",
      "mail_uploads",
      "calendar_events",
      "ai_keys",
      "ai_usage",
      "agent_sessions",
      "agent_messages",
    ]) {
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

    const otherConnection = await asUser(user, userA, () =>
      user.query("UPDATE connected_accounts SET status = 'disconnected' WHERE user_id = $1", [
        userB,
      ]),
    );
    expect(otherConnection.rowCount).toBe(0);
    await expect(
      asUser(user, userA, () =>
        user.query("INSERT INTO connected_accounts (user_id, provider) VALUES ($1, 'slack')", [
          userB,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("never lets one person's mail be read, changed or deleted by another", async () => {
    const changed = await asUser(user, userA, () =>
      user.query("UPDATE emails SET is_unread = true WHERE user_id = $1", [userB]),
    );
    expect(changed.rowCount).toBe(0);
    const deleted = await asUser(user, userA, () =>
      user.query("DELETE FROM emails WHERE user_id = $1", [userB]),
    );
    expect(deleted.rowCount).toBe(0);
    const { rows } = await system.query(
      "SELECT count(*)::int AS n FROM emails WHERE user_id = $1",
      [userB],
    );
    expect(rows[0].n).toBe(1);
  });

  it("never lets one person see, change or delete another's calendar", async () => {
    const seen = await asUser(user, userA, () =>
      user.query("SELECT title FROM calendar_events WHERE user_id = $1", [userB]),
    );
    expect(seen.rows).toEqual([]);
    const changed = await asUser(user, userA, () =>
      user.query("UPDATE calendar_events SET title = 'Mine now' WHERE user_id = $1", [userB]),
    );
    expect(changed.rowCount).toBe(0);
    const deleted = await asUser(user, userA, () =>
      user.query("DELETE FROM calendar_events WHERE user_id = $1", [userB]),
    );
    expect(deleted.rowCount).toBe(0);
    await expect(
      asUser(user, userA, async () => {
        const { rows } = await user.query(
          "SELECT id FROM connected_accounts WHERE provider = 'google_calendar'",
        );
        await user.query(
          `INSERT INTO calendar_events (user_id, connected_account_id, external_id, start_at, end_at)
           VALUES ($1, $2, 'planted', now(), now())`,
          [userB, rows[0].id],
        );
      }),
    ).rejects.toThrow(/row-level security/);
    const { rows } = await system.query("SELECT title FROM calendar_events WHERE user_id = $1", [
      userB,
    ]);
    expect(rows).toEqual([{ title: "Standup" }]);
  });

  it("refuses an event that ends before it starts, and non-https links", async () => {
    const { rows } = await system.query(
      "SELECT id FROM connected_accounts WHERE user_id = $1 AND provider = 'google_calendar'",
      [userA],
    );
    const insert = (end: string, link: string | null) =>
      system.query(
        `INSERT INTO calendar_events (user_id, connected_account_id, external_id, start_at, end_at, meet_url)
         VALUES ($1, $2, gen_random_uuid()::text, '2026-12-24T10:00Z', $3, $4)`,
        [userA, rows[0].id, end, link],
      );
    await expect(insert("2026-12-24T09:00Z", null)).rejects.toThrow(/end_after_start/);
    await expect(insert("2026-12-24T11:00Z", "javascript:alert(1)")).rejects.toThrow(/links_https/);
    await expect(
      insert("2026-12-24T10:00Z", "https://meet.google.com/abc-defg-hij"),
    ).resolves.toBeDefined();
  });

  it("never lets one person cancel another's send or read their attachments", async () => {
    const cancelled = await asUser(user, userA, () =>
      user.query("UPDATE scheduled_actions SET status = 'cancelled' WHERE user_id = $1", [userB]),
    );
    expect(cancelled.rowCount).toBe(0);
    const removed = await asUser(user, userA, () =>
      user.query("DELETE FROM mail_uploads WHERE user_id = $1", [userB]),
    );
    expect(removed.rowCount).toBe(0);
    await expect(
      asUser(user, userA, () =>
        user.query(
          "INSERT INTO mail_uploads (user_id, filename, mime_type, size, data) VALUES ($1, 'x', 'text/plain', 1, 'x'::bytea)",
          [userB],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    // A scheduled send is a record of what happened: app_user can cancel, not delete.
    await expect(
      asUser(user, userA, () =>
        user.query("DELETE FROM scheduled_actions WHERE user_id = $1", [userA]),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("keeps an upload's size honest and within the limit", async () => {
    await expect(
      system.query(
        "INSERT INTO mail_uploads (user_id, filename, mime_type, size, data) VALUES ($1, 'a', 'text/plain', 5, 'hi'::bytea)",
        [userA],
      ),
    ).rejects.toThrow(/mail_uploads_size_matches/);
    await expect(
      system.query(
        "INSERT INTO mail_uploads (user_id, filename, mime_type, size, data) VALUES ($1, '', 'text/plain', 2, 'hi'::bytea)",
        [userA],
      ),
    ).rejects.toThrow(/mail_uploads_filename_length/);
  });

  it("indexes subject and sender for full-text search", async () => {
    const { rows } = await system.query(
      "SELECT count(*)::int AS n FROM emails WHERE user_id = $1 AND search_tsv @@ plainto_tsquery('simple', 'quarterly')",
      [userA],
    );
    expect(rows[0].n).toBe(1);
  });

  it("allows one connection per person and app, and app_user can't delete it", async () => {
    await expect(
      system.query("INSERT INTO connected_accounts (user_id, provider) VALUES ($1, 'gmail')", [
        userA,
      ]),
    ).rejects.toThrow(/connected_accounts_user_provider_key/);
    await expect(
      asUser(user, userA, () =>
        user.query("DELETE FROM connected_accounts WHERE user_id = $1", [userA]),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("does not let app_user change plan, role or email, even on its own row", async () => {
    for (const column of ["plan = 'pro'", "role = 'admin'", "email = 'x@example.com'"]) {
      await expect(
        asUser(user, userA, () => user.query(`UPDATE users SET ${column} WHERE id = $1`, [userA])),
        column,
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("never lets one person read, use or remove another's AI key, or reset their usage", async () => {
    const seen = await asUser(user, userA, () =>
      user.query("SELECT last4 FROM ai_keys WHERE user_id = $1", [userB]),
    );
    expect(seen.rows).toEqual([]);
    const removed = await asUser(user, userA, () =>
      user.query("DELETE FROM ai_keys WHERE user_id = $1", [userB]),
    );
    expect(removed.rowCount).toBe(0);
    await expect(
      asUser(user, userA, () => user.query("DELETE FROM ai_usage WHERE user_id = $1", [userA])),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asUser(user, userA, () =>
        user.query(
          `INSERT INTO ai_keys (user_id, provider, ciphertext, iv, auth_tag, key_version, last4)
           VALUES ($1, 'gemini', '\\x00', decode(repeat('00', 12), 'hex'), decode(repeat('00', 16), 'hex'), 1, 'x')`,
          [userB],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    const { rows } = await system.query(
      "SELECT count(*)::int AS n FROM ai_keys WHERE user_id = $1",
      [userB],
    );
    expect(rows[0].n).toBe(1);
  });

  it("lets everyone read the AI providers and plans, and nobody but the system change them", async () => {
    const providers = await asUser(user, userA, () =>
      user.query("SELECT provider, required_plan FROM ai_provider_catalog ORDER BY sort_order"),
    );
    expect(providers.rows).toEqual([
      { provider: "openai", required_plan: "free" },
      { provider: "gemini", required_plan: "pro" },
      { provider: "anthropic", required_plan: "pro" },
    ]);
    const plans = await asUser(user, userA, () =>
      user.query("SELECT plan, price_amount, ai_chat_per_day FROM plan_limits ORDER BY plan"),
    );
    expect(plans.rows).toEqual([
      { plan: "free", price_amount: 0, ai_chat_per_day: 0 },
      { plan: "pro", price_amount: 49900, ai_chat_per_day: 200 },
    ]);
    for (const sql of [
      "UPDATE plan_limits SET ai_chat_per_day = 99999",
      "UPDATE ai_provider_catalog SET required_plan = 'free'",
      "DELETE FROM plan_limits",
    ]) {
      await expect(
        asUser(user, userA, () => user.query(sql)),
        sql,
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("keeps a stored key's IV and tag the right size", async () => {
    await expect(
      system.query(
        `INSERT INTO ai_keys (user_id, provider, ciphertext, iv, auth_tag, key_version, last4)
         VALUES ($1, 'anthropic', '\\x00', '\\x00', decode(repeat('00', 16), 'hex'), 1, 'x')`,
        [userA],
      ),
    ).rejects.toThrow(/ai_keys_iv_len/);
  });

  it("keeps app_user away from system-only and Corsair tables", async () => {
    for (const table of ["webhook_events", "corsair_accounts", "corsair_permissions"]) {
      await expect(
        asUser(user, userA, () => user.query(`SELECT 1 FROM ${table}`)),
        table,
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("keeps assistant conversations private, even when a message claims your own user id", async () => {
    // Reading, renaming or deleting someone else's conversation finds nothing.
    const read = await asUser(user, userA, () =>
      user.query("SELECT id FROM agent_sessions WHERE id = $1", [sessions[userB]]),
    );
    expect(read.rows).toEqual([]);
    const renamed = await asUser(user, userA, () =>
      user.query("UPDATE agent_sessions SET title = 'mine' WHERE id = $1", [sessions[userB]]),
    );
    expect(renamed.rowCount).toBe(0);
    const removed = await asUser(user, userA, () =>
      user.query("DELETE FROM agent_messages WHERE session_id = $1", [sessions[userB]]),
    );
    expect(removed.rowCount).toBe(0);
    // A message with my user id can't be put into someone else's conversation.
    await expect(
      asUser(user, userA, () =>
        user.query(
          "INSERT INTO agent_messages (session_id, user_id, role, content) VALUES ($1, $2, 'user', 'x')",
          [sessions[userB], userA],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    // Actions need their preview and status; plain messages can't carry them.
    await expect(
      system.query(
        "INSERT INTO agent_messages (session_id, user_id, role, content) VALUES ($1, $2, 'action', '')",
        [sessions[userB], userB],
      ),
    ).rejects.toThrow(/agent_messages_action_shape/);
    await expect(
      system.query("UPDATE agent_sessions SET followup_count = 4 WHERE id = $1", [sessions[userB]]),
    ).rejects.toThrow(/agent_sessions_followups/);
  });

  it("shares feature requests, keeps votes private, and counts every vote once (T7.3)", async () => {
    const { rows } = await asUser(user, userA, () =>
      user.query(
        "INSERT INTO feature_requests (user_id, author_label, title) VALUES ($1, 'Ann', 'Dark mode') RETURNING id",
        [userA],
      ),
    );
    const id = rows[0].id as string;
    // Someone else's name, a head start on votes or a made-up status are refused.
    await expect(
      asUser(user, userA, () =>
        user.query("INSERT INTO feature_requests (user_id, title) VALUES ($1, 'Fake')", [userB]),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      asUser(user, userA, () =>
        user.query(
          "INSERT INTO feature_requests (user_id, title, vote_count) VALUES ($1, 'Rigged', 99)",
          [userA],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      asUser(user, userA, () =>
        user.query("UPDATE feature_requests SET status = 'done' WHERE id = $1", [id]),
      ),
    ).rejects.toThrow(/permission denied/);

    for (const voter of [userA, userB]) {
      await asUser(user, voter, () =>
        user.query("INSERT INTO feature_votes (request_id, user_id) VALUES ($1, $2)", [id, voter]),
      );
    }
    await expect(
      asUser(user, userA, () =>
        user.query("INSERT INTO feature_votes (request_id, user_id) VALUES ($1, $2)", [id, userA]),
      ),
    ).rejects.toThrow(/feature_votes_pkey/);
    const seen = await asUser(user, userB, () =>
      user.query(
        "SELECT r.title, r.vote_count, (SELECT count(*)::int FROM feature_votes) AS votes_i_see FROM feature_requests r",
      ),
    );
    expect(seen.rows).toEqual([{ title: "Dark mode", vote_count: 2, votes_i_see: 1 }]);
    const unvoted = await asUser(user, userB, () =>
      user.query("DELETE FROM feature_votes WHERE request_id = $1", [id]),
    );
    expect(unvoted.rowCount).toBe(1);
    const after = await system.query("SELECT vote_count FROM feature_requests WHERE id = $1", [id]);
    expect(after.rows[0].vote_count).toBe(1);
  });

  it("keeps a deleted author's request as 'Former user' and drops their votes (T7.4)", async () => {
    const { rows } = await system.query(
      "INSERT INTO feature_requests (user_id, author_label, title) VALUES ($1, 'Ann', 'Offline mode') RETURNING id",
      [userA],
    );
    const id = rows[0].id as string;
    await system.query(
      "INSERT INTO feature_votes (request_id, user_id) VALUES ($1, $2), ($1, $3)",
      [id, userA, userB],
    );
    await system.query("DELETE FROM users WHERE id = $1", [userA]);
    const left = await system.query(
      "SELECT user_id, author_label, vote_count FROM feature_requests WHERE id = $1",
      [id],
    );
    expect(left.rows).toEqual([{ user_id: null, author_label: null, vote_count: 1 }]);
  });

  it("shows each person only their own subscriptions and payments, and only webhooks change them", async () => {
    await system.query(
      `INSERT INTO subscriptions (user_id, razorpay_subscription_id, status) VALUES ($1, 'sub_A1', 'active'), ($2, 'sub_B1', 'active')`,
      [userA, userB],
    );
    await system.query(
      `INSERT INTO payments (user_id, razorpay_payment_id, amount, currency, status) VALUES ($1, 'pay_B1', 49900, 'INR', 'captured')`,
      [userB],
    );
    const mine = await asUser(user, userA, () =>
      user.query(
        "SELECT razorpay_subscription_id AS id, (SELECT count(*)::int FROM payments) AS payments FROM subscriptions",
      ),
    );
    expect(mine.rows).toEqual([{ id: "sub_A1", payments: 0 }]);
    // Starting one as already active, or changing its status, isn't allowed.
    await expect(
      asUser(user, userA, () =>
        user.query(
          "INSERT INTO subscriptions (user_id, razorpay_subscription_id, status) VALUES ($1, 'sub_A2', 'active')",
          [userA],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      asUser(user, userA, () => user.query("UPDATE subscriptions SET status = 'active'")),
    ).rejects.toThrow(/permission denied/);
    const cancelled = await asUser(user, userA, () =>
      user.query("UPDATE subscriptions SET cancel_at_period_end = true"),
    );
    expect(cancelled.rowCount).toBe(1);
    await expect(
      asUser(user, userA, () =>
        user.query(
          "INSERT INTO payments (user_id, razorpay_payment_id, amount, currency, status) VALUES ($1, 'pay_A9', 1, 'INR', 'captured')",
          [userA],
        ),
      ),
    ).rejects.toThrow(/permission denied/);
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

  it("deletes a user's settings, history and connections with the user (ON DELETE CASCADE)", async () => {
    await system.query("DELETE FROM users WHERE id = $1", [userA]);
    for (const table of [
      "user_settings",
      "history_log",
      "connected_accounts",
      "emails",
      "email_priority",
      "scheduled_actions",
      "mail_uploads",
      "calendar_events",
      "ai_keys",
      "ai_usage",
      "agent_sessions",
      "agent_messages",
    ]) {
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
