/**
 * Clerk webhooks (SECURITY §8, T1.26): signature and timestamp checks, idempotency,
 * re-claiming a failed event, and what each handled event does to our data.
 */
import { and, eq, systemDb } from "@repo/database";
import {
  historyLogTable,
  userSettingsTable,
  usersTable,
  webhookEventsTable,
} from "@repo/database/schema";
import { truncateAppTables, testDatabaseUrls } from "@repo/database/testing";
import { beforeEach, describe, expect, it } from "vitest";
import HistoryService from "../history";
import { clerkUserEvent, signTestWebhook } from "../testing";
import UserService from "../user";
import { ConflictError } from "../utils/errors";
import WebhooksService from "./index";

const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services").admin;
const history = new HistoryService();
const users = new UserService();
const webhooks = new WebhooksService(users, history);

async function eventRow(eventId: string) {
  const [row] = await systemDb
    .select()
    .from(webhookEventsTable)
    .where(and(eq(webhookEventsTable.provider, "clerk"), eq(webhookEventsTable.eventId, eventId)));
  return row;
}

async function userByClerkId(clerkId: string) {
  const [row] = await systemDb.select().from(usersTable).where(eq(usersTable.clerkId, clerkId));
  return row;
}

beforeEach(async () => {
  await truncateAppTables(adminUrl);
});

describe("WebhooksService.handleClerk: verification", () => {
  it("rejects a body signed with another secret", async () => {
    const { body, headers } = signTestWebhook(clerkUserEvent("user.created", { id: "user_x" }), {
      secret: `whsec_${Buffer.from("not-the-real-secret-at-all").toString("base64")}`,
    });
    await expect(webhooks.handleClerk(body, headers)).resolves.toEqual({
      status: "rejected",
      reason: "invalid-signature",
    });
    expect(await userByClerkId("user_x")).toBeUndefined();
  });

  it("rejects a body changed after signing", async () => {
    const { body, headers } = signTestWebhook(clerkUserEvent("user.created", { id: "user_x" }));
    const tampered = body.replace("user_x", "user_y");
    expect((await webhooks.handleClerk(tampered, headers)).status).toBe("rejected");
  });

  it("rejects a stale timestamp (replay outside Svix's tolerance)", async () => {
    const { body, headers } = signTestWebhook(clerkUserEvent("user.created", { id: "user_x" }), {
      at: new Date(Date.now() - 10 * 60_000),
    });
    expect((await webhooks.handleClerk(body, headers)).status).toBe("rejected");
  });

  it("rejects missing headers", async () => {
    const { body } = signTestWebhook(clerkUserEvent("user.created", { id: "user_x" }));
    expect((await webhooks.handleClerk(body, {})).status).toBe("rejected");
  });

  it("records nothing for a rejected event", async () => {
    const { body, headers } = signTestWebhook({ type: "user.created", data: {} });
    await webhooks.handleClerk(body, { ...headers, "svix-signature": "v1,AAAA" });
    expect(await eventRow(headers["svix-id"])).toBeUndefined();
  });
});

describe("WebhooksService.handleClerk: events", () => {
  it("user.created makes the user and default settings, once", async () => {
    const signed = signTestWebhook(
      clerkUserEvent("user.created", {
        id: "user_new",
        email: "new@example.test",
        firstName: "Asha",
      }),
    );
    expect(await webhooks.handleClerk(signed.body, signed.headers)).toEqual({
      status: "processed",
      eventType: "user.created",
    });
    const user = await userByClerkId("user_new");
    expect(user).toMatchObject({ email: "new@example.test", firstName: "Asha" });
    const settings = await systemDb
      .select()
      .from(userSettingsTable)
      .where(eq(userSettingsTable.userId, user!.id));
    expect(settings).toHaveLength(1);
    expect(await eventRow(signed.headers["svix-id"])).toMatchObject({
      status: "processed",
      userId: user!.id,
    });

    // The same delivery again (Svix retry) is skipped, not applied twice.
    expect(await webhooks.handleClerk(signed.body, signed.headers)).toEqual({
      status: "skipped",
      reason: "duplicate",
      eventType: "user.created",
    });
  });

  it("user.updated updates the profile", async () => {
    const created = signTestWebhook(
      clerkUserEvent("user.created", { id: "user_u", email: "u@example.test" }),
    );
    await webhooks.handleClerk(created.body, created.headers);
    const updated = signTestWebhook(
      clerkUserEvent("user.updated", { id: "user_u", email: "u2@example.test", lastName: "Rao" }),
    );
    expect((await webhooks.handleClerk(updated.body, updated.headers)).status).toBe("processed");
    expect(await userByClerkId("user_u")).toMatchObject({
      email: "u2@example.test",
      lastName: "Rao",
    });
  });

  it("user.deleted removes the user and is safe to repeat", async () => {
    const created = signTestWebhook(clerkUserEvent("user.created", { id: "user_d" }));
    await webhooks.handleClerk(created.body, created.headers);
    const deleted = signTestWebhook(clerkUserEvent("user.deleted", { id: "user_d" }));
    expect((await webhooks.handleClerk(deleted.body, deleted.headers)).status).toBe("processed");
    expect(await userByClerkId("user_d")).toBeUndefined();

    const again = signTestWebhook(clerkUserEvent("user.deleted", { id: "user_d" }));
    expect((await webhooks.handleClerk(again.body, again.headers)).status).toBe("processed");
  });

  it("session.created writes a login history entry for a known user", async () => {
    const created = signTestWebhook(clerkUserEvent("user.created", { id: "user_s" }));
    await webhooks.handleClerk(created.body, created.headers);
    const session = signTestWebhook({
      type: "session.created",
      object: "event",
      data: { id: "sess_1", user_id: "user_s" },
    });
    expect((await webhooks.handleClerk(session.body, session.headers)).status).toBe("processed");
    const user = await userByClerkId("user_s");
    const entries = await systemDb
      .select()
      .from(historyLogTable)
      .where(eq(historyLogTable.userId, user!.id));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ action: "login", source: "user", entityId: "sess_1" });
  });

  it("session.created for an unknown user is a no-op", async () => {
    const session = signTestWebhook({
      type: "session.created",
      data: { id: "sess_2", user_id: "user_unknown" },
    });
    expect((await webhooks.handleClerk(session.body, session.headers)).status).toBe("processed");
    expect(await systemDb.select().from(historyLogTable)).toHaveLength(0);
  });

  it("ignores event types it does not handle", async () => {
    const signed = signTestWebhook({ type: "organization.created", data: { id: "org_1" } });
    expect(await webhooks.handleClerk(signed.body, signed.headers)).toEqual({
      status: "skipped",
      reason: "ignored-event",
      eventType: "organization.created",
    });
    expect(await eventRow(signed.headers["svix-id"])).toMatchObject({ status: "skipped" });
  });

  it("marks a failing event failed, rethrows, and processes it on the sender's retry", async () => {
    const first = signTestWebhook(
      clerkUserEvent("user.created", { id: "user_first", email: "same@example.test" }),
    );
    await webhooks.handleClerk(first.body, first.headers);

    // Another Clerk user with the same email cannot be stored: the handler fails.
    const clash = signTestWebhook(
      clerkUserEvent("user.created", { id: "user_clash", email: "same@example.test" }),
    );
    await expect(webhooks.handleClerk(clash.body, clash.headers)).rejects.toBeInstanceOf(
      ConflictError,
    );
    const failed = await eventRow(clash.headers["svix-id"]);
    expect(failed?.status).toBe("failed");
    expect(failed?.error).toBeTruthy();

    // The clash is resolved (first user deleted); Svix retries the SAME delivery.
    const removed = signTestWebhook(clerkUserEvent("user.deleted", { id: "user_first" }));
    await webhooks.handleClerk(removed.body, removed.headers);
    const retry = signTestWebhook(JSON.parse(clash.body), { id: clash.headers["svix-id"] });
    expect((await webhooks.handleClerk(retry.body, retry.headers)).status).toBe("processed");
    expect(await eventRow(clash.headers["svix-id"])).toMatchObject({
      status: "processed",
      error: null,
    });
    expect(await userByClerkId("user_clash")).toBeTruthy();
  });
});
