/**
 * AiService against the test database and a fake provider (T5.1, T5.3, T5.3b; SECURITY
 * §5): checking, saving (encrypted, last4 only), removing and choosing models for own
 * keys; Pro gating; which AI a call uses; daily caps on the app's key; and that one
 * person's key is never used, shown or touched for another.
 */
import { eq, systemDb } from "@repo/database";
import {
  aiKeysTable,
  aiUsageTable,
  historyLogTable,
  planLimitsTable,
  usersTable,
} from "@repo/database/schema";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Fetch } from "../clients/llm";
import HistoryService from "../history";
import UserService from "../user";
import { aiKeyAad, decryptSecret } from "../utils/crypto";
import { appKeyring } from "../utils/keyring";
import AiService, { APP_AI_MODELS, type AppAi } from "./index";
import { providersOutputSchema } from "./model";

const adminUrl = testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services").admin;
const users = new UserService();
const OPENAI_KEY = "sk-proj-mykey0123456789abcdWXYZ";
const GEMINI_KEY = "AIzaSyD-mykey0123456789abcdEFGH";
const APP_KEY = "sk-app-key-0123456789abcdefghij";
const APP_GEMINI_KEY = "AIzaSyApp-key0123456789abcdefgh";
const NOW = new Date("2026-12-25T06:00:00Z");

/** A provider that accepts `good` keys, answers "hello", and records who called. */
let fetchCalls: { url: string; auth: string | null }[];
let refuseAll = false;
const fakeFetch = vi.fn<Fetch>(async (input, init) => {
  const url = String(input);
  const headers = new Headers(init?.headers);
  const auth = headers.get("authorization") ?? headers.get("x-goog-api-key");
  fetchCalls.push({ url, auth });
  const key = auth?.replace(/^Bearer /, "") ?? "";
  if (refuseAll || key.includes("bad")) return new Response("{}", { status: 401 });
  if (key.includes("broke")) return new Response("{}", { status: 429 });
  if (url.endsWith("/responses")) {
    return Response.json({
      output: [{ type: "message", content: [{ type: "output_text", text: "hello" }] }],
    });
  }
  if (url.includes(":generateContent")) {
    return Response.json({ candidates: [{ content: { parts: [{ text: "hello" }] } }] });
  }
  return Response.json({ data: [] });
});

let appAi: AppAi;
let service: AiService;

async function seedUser(clerkId: string, plan: "free" | "pro" = "free") {
  const { userId } = await users.upsertFromClerkProfile({
    clerkId,
    email: `${clerkId}@example.test`,
    firstName: "Priya",
    lastName: null,
    imageUrl: null,
  });
  await systemDb.update(usersTable).set({ plan }).where(eq(usersTable.id, userId));
  return userId;
}

const say = (s: AiService, userId: string, now = NOW) =>
  s.run(
    userId,
    "chat",
    async (client, model) => ({
      provider: client.provider,
      model,
      text: (await client.complete({ model, messages: [{ role: "user", content: "hi" }] })).text,
    }),
    now,
  );

beforeEach(async () => {
  await truncateAppTables(adminUrl);
  fetchCalls = [];
  refuseAll = false;
  fakeFetch.mockClear();
  appAi = null;
  service = new AiService(new HistoryService(), { fetch: fakeFetch, appAi: () => appAi });
});

describe("the Your AI key page (T5.3)", () => {
  it("lists providers from the catalog, locks Gemini and Claude on Free, and says what to do", async () => {
    const userId = await seedUser("user_free");
    const out = providersOutputSchema.parse(await service.providers(userId, NOW));
    expect(out.providers.map((p) => [p.id, p.displayName, p.keyPrefix, p.locked])).toEqual([
      ["openai", "OpenAI", "sk-", false],
      ["gemini", "Google Gemini", "AIza", true],
      ["anthropic", "Anthropic (Claude)", "sk-ant-", true],
    ]);
    expect(out.providers[0]?.models.map((m) => m.id)).toEqual(["gpt-6-luna", "gpt-6-sol"]);
    expect(out.status).toEqual({
      plan: "free",
      available: false,
      source: null,
      provider: null,
      model: null,
      reason: "add_key",
      chat: null,
    });
  });

  it("checks a key with the provider and says plainly what's wrong", async () => {
    const userId = await seedUser("user_free");
    await expect(service.checkKey(userId, "openai", OPENAI_KEY)).resolves.toEqual({ ok: true });
    expect(fetchCalls).toEqual([
      { url: "https://api.openai.com/v1/models", auth: `Bearer ${OPENAI_KEY}` },
    ]);

    const cases = [
      [
        "openai",
        "AIza-not-an-openai-key-0123456789",
        "That doesn't look like a OpenAI key. It starts with sk-",
      ],
      [
        "openai",
        "sk-bad-key-0123456789abcdefgh",
        "That key didn't work. Check you copied all of it.",
      ],
      [
        "openai",
        "sk-broke-key-0123456789abcdefg",
        "OpenAI says this key is out of credit or busy. Check it with OpenAI, then try again.",
      ],
    ] as const;
    for (const [provider, key, message] of cases) {
      await expect(service.checkKey(userId, provider, key)).rejects.toMatchObject({
        userMessage: message,
      });
    }
    await expect(service.checkKey(userId, "gemini", GEMINI_KEY)).rejects.toMatchObject({
      code: "FORBIDDEN",
      userMessage: "Google Gemini keys are available on Pro.",
    });
  });

  it("saves a key encrypted to its owner and provider, shows last4 only, and records it", async () => {
    const userId = await seedUser("user_free");
    const info = await service.saveKey(userId, {
      provider: "openai",
      key: `  ${OPENAI_KEY}\n`,
      model: "gpt-6-sol",
    });
    expect(info).toMatchObject({ last4: "WXYZ", model: "gpt-6-sol", lastUsedAt: null });
    expect(JSON.stringify(info)).not.toContain(OPENAI_KEY);

    const [row] = await systemDb.select().from(aiKeysTable);
    expect(row!.ciphertext.toString("utf8")).not.toContain("mykey");
    const sealed = {
      ciphertext: row!.ciphertext,
      iv: row!.iv,
      authTag: row!.authTag,
      keyVersion: row!.keyVersion,
    };
    expect(decryptSecret(sealed, (v) => aiKeyAad(userId, "openai", v), appKeyring)).toBe(
      OPENAI_KEY,
    );
    // Copied to another person or provider, it can't be read.
    expect(() => decryptSecret(sealed, (v) => aiKeyAad(userId, "gemini", v), appKeyring)).toThrow();
    const other = await seedUser("user_other");
    expect(() => decryptSecret(sealed, (v) => aiKeyAad(other, "openai", v), appKeyring)).toThrow();

    const history = await systemDb.select().from(historyLogTable);
    expect(history.map((h) => [h.action, h.summary])).toEqual([
      ["ai_key_added", "Added your OpenAI key (•••• WXYZ)"],
    ]);
    expect(JSON.stringify(history)).not.toContain(OPENAI_KEY);

    const page = await service.providers(userId, NOW);
    expect(page.providers[0]?.key).toMatchObject({ last4: "WXYZ", model: "gpt-6-sol" });
    expect(page.status).toMatchObject({
      available: true,
      source: "own",
      provider: "openai",
      model: "gpt-6-sol",
    });
  });

  it("stores nothing when the provider refuses the key", async () => {
    const userId = await seedUser("user_free");
    await expect(
      service.saveKey(userId, { provider: "openai", key: "sk-bad-key-0123456789abcdefgh" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(await systemDb.select().from(aiKeysTable)).toEqual([]);
  });

  it("replaces a key, changes its model within the allowlist, and removes it for good", async () => {
    const userId = await seedUser("user_free");
    await service.saveKey(userId, { provider: "openai", key: OPENAI_KEY });
    await service.saveKey(userId, { provider: "openai", key: "sk-proj-newkey0123456789abcd1234" });
    expect((await systemDb.select().from(aiKeysTable)).map((k) => k.last4)).toEqual(["1234"]);

    expect((await service.setModel(userId, "openai", "gpt-6-sol")).model).toBe("gpt-6-sol");
    await expect(service.setModel(userId, "openai", "gpt-6-astra")).rejects.toMatchObject({
      userMessage: "Choose one of the models listed.",
    });
    await expect(service.setModel(userId, "gemini", "gemini-3.8-flash")).rejects.toMatchObject({
      userMessage: "Add a Google Gemini key first.",
    });

    expect(await service.removeKey(userId, "openai")).toEqual({ removed: true });
    expect(await service.removeKey(userId, "openai")).toEqual({ removed: false });
    expect(await systemDb.select().from(aiKeysTable)).toEqual([]);
    const actions = (await systemDb.select().from(historyLogTable)).map((h) => h.summary);
    expect(actions).toContain("Removed your OpenAI key");
  });
});

describe("which AI a call uses (T5.3b)", () => {
  it("uses the person's own key with their model, without counting, and notes when it was used", async () => {
    const userId = await seedUser("user_free");
    await service.saveKey(userId, { provider: "openai", key: OPENAI_KEY, model: "gpt-6-sol" });
    fetchCalls = [];
    expect(await say(service, userId)).toEqual({
      provider: "openai",
      model: "gpt-6-sol",
      text: "hello",
    });
    expect(fetchCalls).toEqual([
      { url: "https://api.openai.com/v1/responses", auth: `Bearer ${OPENAI_KEY}` },
    ]);
    expect(await systemDb.select().from(aiUsageTable)).toEqual([]);
    const [row] = await systemDb.select().from(aiKeysTable);
    expect(row?.lastUsedAt?.toISOString()).toBe(NOW.toISOString());
  });

  it("never gives a Free person the app's key", async () => {
    appAi = { provider: "openai", apiKey: APP_KEY, model: "gpt-6-luna" };
    const userId = await seedUser("user_free");
    await expect(say(service, userId)).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      userMessage: "Add your own AI key, or upgrade to Pro, to use the assistant.",
    });
    expect(fetchCalls).toEqual([]);
  });

  it("gives Pro the app's cheap model, counted against today's cap", async () => {
    const userId = await seedUser("user_pro", "pro");
    await expect(say(service, userId)).rejects.toMatchObject({
      userMessage: "OneDesk's built-in AI isn't set up here yet. Add your own AI key to use it.",
    });

    appAi = { provider: "openai", apiKey: APP_KEY, model: "gpt-6-luna" };
    await systemDb
      .update(planLimitsTable)
      .set({ aiChatPerDay: 2 })
      .where(eq(planLimitsTable.plan, "pro"));
    expect(await say(service, userId)).toMatchObject({ model: "gpt-6-luna" });
    expect(fetchCalls.at(-1)?.auth).toBe(`Bearer ${APP_KEY}`);
    await say(service, userId);
    await expect(say(service, userId)).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
      userMessage:
        "You've reached today's AI limit. It resets at midnight, or add your own key for no limit.",
    });
    expect((await service.aiStatus(userId, NOW)).chat).toEqual({ used: 2, limit: 2 });

    // Tomorrow (in the person's own zone) starts again.
    await users.syncTimeZone(userId, "Asia/Kolkata");
    const nextDay = new Date("2026-12-25T19:00:00Z"); // 00:30 on the 26th in India
    expect(await say(service, userId, nextDay)).toMatchObject({ text: "hello" });
    await systemDb
      .update(planLimitsTable)
      .set({ aiChatPerDay: 200 })
      .where(eq(planLimitsTable.plan, "pro"));
  });

  it("gives Pro the app's Gemini key by default, and says so", async () => {
    appAi = { provider: "gemini", apiKey: APP_GEMINI_KEY, model: APP_AI_MODELS.gemini };
    const userId = await seedUser("user_pro", "pro");
    expect(await say(service, userId)).toEqual({
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
      text: "hello",
    });
    expect(fetchCalls.at(-1)).toEqual({
      url: "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      auth: APP_GEMINI_KEY,
    });
    expect(await service.aiStatus(userId, NOW)).toMatchObject({
      source: "app",
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
    });
  });

  it("lets only one of two calls through when one use is left", async () => {
    appAi = { provider: "openai", apiKey: APP_KEY, model: "gpt-6-luna" };
    const userId = await seedUser("user_pro", "pro");
    await systemDb
      .update(planLimitsTable)
      .set({ aiChatPerDay: 1 })
      .where(eq(planLimitsTable.plan, "pro"));
    const results = await Promise.allSettled([say(service, userId), say(service, userId)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const [usage] = await systemDb.select().from(aiUsageTable);
    expect(usage?.count).toBe(1);
    await systemDb
      .update(planLimitsTable)
      .set({ aiChatPerDay: 200 })
      .where(eq(planLimitsTable.plan, "pro"));
  });

  it("prefers the newest usable key, and skips a Pro-only key after Pro ends", async () => {
    const userId = await seedUser("user_pro", "pro");
    await service.saveKey(userId, { provider: "openai", key: OPENAI_KEY });
    await service.saveKey(userId, { provider: "gemini", key: GEMINI_KEY });
    expect(await say(service, userId)).toMatchObject({
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
    });

    await systemDb.update(usersTable).set({ plan: "free" }).where(eq(usersTable.id, userId));
    expect(await say(service, userId)).toMatchObject({ provider: "openai" });
  });

  it("explains when a provider refuses the person's own key later", async () => {
    const userId = await seedUser("user_free");
    await service.saveKey(userId, { provider: "openai", key: OPENAI_KEY });
    refuseAll = true;
    await expect(say(service, userId)).rejects.toMatchObject({
      userMessage: "OpenAI refused your key. Check it on the Your AI key page.",
    });
  });

  it("never uses, shows or removes one person's key for another", async () => {
    const owner = await seedUser("user_owner");
    const other = await seedUser("user_other");
    await service.saveKey(owner, { provider: "openai", key: OPENAI_KEY });
    fetchCalls = [];
    await expect(say(service, other)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(fetchCalls).toEqual([]);
    expect((await service.providers(other, NOW)).providers.every((p) => p.key === null)).toBe(true);
    expect(await service.removeKey(other, "openai")).toEqual({ removed: false });
    expect(await systemDb.select().from(aiKeysTable)).toHaveLength(1);
  });
});
