/**
 * AiService (T5.1, T5.3, T5.3b; ARCHITECTURE §9.1, SECURITY §5).
 *
 * - People's own keys (BYOK): checked with the provider before saving, stored with
 *   AES-256-GCM (AAD binds the key to its owner and provider), never returned or logged;
 *   last4 only. Gemini and Claude keys need Pro (D25).
 * - Which AI a call uses: the person's own key (no daily limit) → the app's own key (Gemini by default, D120),
 *   only on Pro and only its cheap model, counted against today's cap in `plan_limits`
 *   → otherwise "add a key or upgrade" (D21).
 * - `run` is how other services call AI: resolve, count, call, record use.
 */
import { and, desc, eq, sql, type Tx } from "@repo/database";
import {
  aiKeysTable,
  aiProviderCatalogTable,
  aiUsageTable,
  planLimitsTable,
  userSettingsTable,
  usersTable,
  type AiCatalogModel,
  type AiMetric,
  type AiProvider,
} from "@repo/database/schema";
import { logger } from "@repo/logger";
import { LlmError, llmClient, type Fetch, type LlmClient } from "../clients/llm";
import { env } from "../env";
import type HistoryService from "../history";
import { aiKeyAad, decryptSecret, encryptSecret, lastFour, type Keyring } from "../utils/crypto";
import { withUserTx } from "../utils/db-context";
import { localDateKey } from "../utils/dates";
import {
  AppError,
  ForbiddenError,
  RateLimitedError,
  UpstreamError,
  ValidationError,
} from "../utils/errors";
import { appKeyring } from "../utils/keyring";
import type { AiKeyInfo, AiStatus, ProvidersOutput } from "./model";

type Catalog = typeof aiProviderCatalogTable.$inferSelect;
type KeyRow = typeof aiKeysTable.$inferSelect;
type Plan = "free" | "pro";

/** The app's own key, when this server has one (Pro only, D21). */
/** The app's own AI for Pro people without a key: Gemini by default (D120). */
export type AppAi = { provider: "gemini" | "openai"; apiKey: string; model: string } | null;

/** The cheap model each provider's app key uses unless AI_MODEL_DEFAULT says otherwise. */
export const APP_AI_MODELS = { gemini: "gemini-3.5-flash-lite", openai: "gpt-6-luna" } as const;

const APP_AI_NAMES = { gemini: "Google Gemini", openai: "OpenAI" } as const;

/** AI isn't available to this person: add a key, upgrade, or the server has no app key. */
export class AiUnavailableError extends AppError {
  readonly code = "PRECONDITION_FAILED";
  constructor(readonly reason: "add_key" | "not_configured") {
    super(
      `ai unavailable: ${reason}`,
      reason === "add_key"
        ? "Add your own AI key, or upgrade to Pro, to use the assistant."
        : "OneDesk's built-in AI isn't set up here yet. Add your own AI key to use it.",
    );
  }
}

/** Today's cap on the app's AI is used up (own keys have none). */
export class AiLimitReachedError extends RateLimitedError {
  constructor() {
    super(
      "ai daily limit reached",
      "You've reached today's AI limit. It resets at midnight, or add your own key for no limit.",
    );
  }
}

/** The person's own key stopped working (revoked, out of credit, …). */
export class AiKeyRejectedError extends AppError {
  readonly code = "PRECONDITION_FAILED";
  constructor(displayName: string) {
    super(
      "own ai key refused",
      `${displayName} refused your key. Check it on the Your AI key page.`,
    );
  }
}

/** Which AI a call uses (never leaves the server: it holds the key in memory). */
type Resolved = {
  source: "own" | "app";
  provider: AiProvider;
  displayName: string;
  model: string;
  client: LlmClient;
  keyId: string | null;
};

const METRIC_COLUMN = {
  chat: planLimitsTable.aiChatPerDay,
  classify: planLimitsTable.aiClassifyPerDay,
  embed: planLimitsTable.aiEmbedPerDay,
} as const;

export default class AiService {
  constructor(
    private readonly history: HistoryService,
    private readonly options: {
      fetch?: Fetch;
      appAi?: () => AppAi;
      keyring?: Keyring;
    } = {},
  ) {}

  private get fetch(): Fetch {
    return this.options.fetch ?? fetch;
  }
  private get keyring(): Keyring {
    return this.options.keyring ?? appKeyring;
  }
  private appAi(): AppAi {
    if (this.options.appAi) return this.options.appAi();
    const provider = env.AI_APP_PROVIDER;
    const apiKey = provider === "gemini" ? env.GEMINI_API_KEY : env.OPENAI_API_KEY;
    if (!apiKey) return null;
    return { provider, apiKey, model: env.AI_MODEL_DEFAULT ?? APP_AI_MODELS[provider] };
  }

  // ── the Your AI key page ──────────────────────────────────────────────────

  /** Providers (from the catalog), the person's saved keys (last4 only) and AI status. */
  async providers(userId: string, now: Date = new Date()): Promise<ProvidersOutput> {
    return withUserTx(userId, async (tx) => {
      const [plan, catalog, keys] = await Promise.all([
        this.plan(tx, userId),
        this.catalog(tx),
        tx.select().from(aiKeysTable).where(eq(aiKeysTable.userId, userId)),
      ]);
      const byProvider = new Map(keys.map((k) => [k.provider, k]));
      return {
        providers: catalog.map((c) => {
          const key = byProvider.get(c.provider);
          return {
            id: c.provider,
            displayName: c.displayName,
            consoleUrl: c.consoleUrl,
            keyPrefix: c.keyPrefix,
            requiredPlan: c.requiredPlan,
            locked: c.requiredPlan === "pro" && plan !== "pro",
            models: c.models,
            key: key ? keyInfo(key, c) : null,
          };
        }),
        status: await this.status(tx, userId, plan, catalog, keys, now),
      };
    });
  }

  /** Checks a key with the provider (a minimal signed-in call). Nothing is stored. */
  async checkKey(userId: string, provider: AiProvider, key: string): Promise<{ ok: true }> {
    const catalog = await withUserTx(userId, async (tx) => {
      const c = await this.providerFor(tx, provider);
      await this.requirePlan(tx, userId, c);
      return c;
    });
    const trimmed = key.trim();
    if (!trimmed.startsWith(catalog.keyPrefix)) {
      throw new ValidationError(
        "key prefix",
        `That doesn't look like a ${catalog.displayName} key. It starts with ${catalog.keyPrefix}`,
      );
    }
    try {
      await llmClient(provider, trimmed, this.fetch).checkKey();
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      if (error.kind === "auth" || error.kind === "bad_request") {
        throw new ValidationError(
          "key refused",
          "That key didn't work. Check you copied all of it.",
        );
      }
      if (error.kind === "rate_limited") {
        throw new ValidationError(
          "key rate limited",
          `${catalog.displayName} says this key is out of credit or busy. Check it with ${catalog.displayName}, then try again.`,
        );
      }
      throw new UpstreamError(catalog.displayName, { cause: error });
    }
    return { ok: true };
  }

  /**
   * Saves a key: checked again here (never trusting the page), encrypted, replacing any
   * earlier key for that provider, and recorded in history.
   */
  async saveKey(
    userId: string,
    input: { provider: AiProvider; key: string; model?: string | undefined },
  ): Promise<AiKeyInfo> {
    await this.checkKey(userId, input.provider, input.key);
    const key = input.key.trim();
    return withUserTx(userId, async (tx) => {
      const catalog = await this.providerFor(tx, input.provider);
      const model = input.model ? allowedModel(catalog, input.model) : null;
      const sealed = encryptSecret(key, (v) => aiKeyAad(userId, input.provider, v), this.keyring);
      const values = {
        ciphertext: sealed.ciphertext,
        iv: sealed.iv,
        authTag: sealed.authTag,
        keyVersion: sealed.keyVersion,
        last4: lastFour(key),
        model,
        lastUsedAt: null,
      };
      const [row] = await tx
        .insert(aiKeysTable)
        .values({ userId, provider: input.provider, ...values })
        .onConflictDoUpdate({
          target: [aiKeysTable.userId, aiKeysTable.provider],
          set: { ...values, createdAt: new Date() },
        })
        .returning();
      if (!row) throw new Error("ai key upsert returned no row");
      await this.history.log(tx, userId, {
        action: "ai_key_added",
        source: "user",
        summary: `Added your ${catalog.displayName} key (•••• ${row.last4})`,
        entityType: "ai_key",
        metadata: { provider: input.provider },
      });
      return keyInfo(row, catalog);
    });
  }

  /** Removes a key for good (hard delete) and records it. */
  async removeKey(userId: string, provider: AiProvider): Promise<{ removed: boolean }> {
    return withUserTx(userId, async (tx) => {
      const gone = await tx
        .delete(aiKeysTable)
        .where(and(eq(aiKeysTable.userId, userId), eq(aiKeysTable.provider, provider)))
        .returning({ id: aiKeysTable.id });
      if (gone.length === 0) return { removed: false };
      const catalog = await this.providerFor(tx, provider);
      await this.history.log(tx, userId, {
        action: "ai_key_removed",
        source: "user",
        summary: `Removed your ${catalog.displayName} key`,
        entityType: "ai_key",
        metadata: { provider },
      });
      return { removed: true };
    });
  }

  /** Chooses the model for an own key, from the provider's allowlist (Q15). */
  async setModel(userId: string, provider: AiProvider, model: string): Promise<AiKeyInfo> {
    return withUserTx(userId, async (tx) => {
      const catalog = await this.providerFor(tx, provider);
      const chosen = allowedModel(catalog, model);
      const [row] = await tx
        .update(aiKeysTable)
        .set({ model: chosen })
        .where(and(eq(aiKeysTable.userId, userId), eq(aiKeysTable.provider, provider)))
        .returning();
      if (!row) {
        throw new ValidationError("no key", `Add a ${catalog.displayName} key first.`);
      }
      return keyInfo(row, catalog);
    });
  }

  // ── using AI ──────────────────────────────────────────────────────────────

  /**
   * Runs one AI call for a person: picks their key (or the app's on Pro, counting it
   * against today's `metric` cap first), calls `fn`, and records when their key was used.
   * Provider failures become plain-language errors; nothing about the call is logged.
   */
  async run<T>(
    userId: string,
    metric: AiMetric,
    fn: (client: LlmClient, model: string) => Promise<T>,
    now: Date = new Date(),
  ): Promise<T> {
    const resolved = await withUserTx(userId, async (tx) => {
      const r = await this.resolve(tx, userId);
      if (r.source === "app") await this.consume(tx, userId, metric, now);
      return r;
    });
    let result: T;
    try {
      result = await fn(resolved.client, resolved.model);
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      logger.warn("AI call failed", {
        kind: error.kind,
        status: error.status,
        source: resolved.source,
      });
      if (error.kind === "auth" && resolved.source === "own") {
        throw new AiKeyRejectedError(resolved.displayName);
      }
      if (error.kind === "rate_limited") {
        throw new RateLimitedError(
          "provider rate limited",
          `${resolved.displayName} is busy right now. Try again in a minute.`,
        );
      }
      throw new UpstreamError(resolved.displayName, { cause: error });
    }
    if (resolved.keyId) {
      await withUserTx(userId, (tx) =>
        tx.update(aiKeysTable).set({ lastUsedAt: now }).where(eq(aiKeysTable.id, resolved.keyId!)),
      );
    }
    return result;
  }

  /** Whether AI works for this person right now (for empty states). */
  async aiStatus(userId: string, now: Date = new Date()): Promise<AiStatus> {
    return (await this.providers(userId, now)).status;
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private async plan(tx: Tx, userId: string): Promise<Plan> {
    const [row] = await tx
      .select({ plan: usersTable.plan })
      .from(usersTable)
      .where(eq(usersTable.id, userId));
    return row?.plan ?? "free";
  }

  private catalog(tx: Tx): Promise<Catalog[]> {
    return tx
      .select()
      .from(aiProviderCatalogTable)
      .where(eq(aiProviderCatalogTable.enabled, true))
      .orderBy(aiProviderCatalogTable.sortOrder);
  }

  private async providerFor(tx: Tx, provider: AiProvider): Promise<Catalog> {
    const [row] = await tx
      .select()
      .from(aiProviderCatalogTable)
      .where(
        and(
          eq(aiProviderCatalogTable.provider, provider),
          eq(aiProviderCatalogTable.enabled, true),
        ),
      );
    if (!row) throw new ValidationError("provider disabled", "That provider isn't available.");
    return row;
  }

  private async requirePlan(tx: Tx, userId: string, catalog: Catalog): Promise<void> {
    if (catalog.requiredPlan === "pro" && (await this.plan(tx, userId)) !== "pro") {
      throw new ForbiddenError(
        "provider needs pro",
        `${catalog.displayName} keys are available on Pro.`,
      );
    }
  }

  /** Own key (newest usable) → the app's key on Pro → AiUnavailableError. */
  private async resolve(tx: Tx, userId: string): Promise<Resolved> {
    const [plan, catalog, keys] = await Promise.all([
      this.plan(tx, userId),
      this.catalog(tx),
      tx
        .select()
        .from(aiKeysTable)
        .where(eq(aiKeysTable.userId, userId))
        .orderBy(desc(aiKeysTable.updatedAt)),
    ]);
    const own = usableKey(keys, catalog, plan);
    if (own) {
      const apiKey = decryptSecret(
        {
          ciphertext: own.key.ciphertext,
          iv: own.key.iv,
          authTag: own.key.authTag,
          keyVersion: own.key.keyVersion,
        },
        (v) => aiKeyAad(userId, own.key.provider, v),
        this.keyring,
      );
      return {
        source: "own",
        provider: own.key.provider,
        displayName: own.catalog.displayName,
        model: modelFor(own.key, own.catalog),
        client: llmClient(own.key.provider, apiKey, this.fetch),
        keyId: own.key.id,
      };
    }
    if (plan !== "pro") throw new AiUnavailableError("add_key");
    const app = this.appAi();
    if (!app) throw new AiUnavailableError("not_configured");
    return {
      source: "app",
      provider: app.provider,
      displayName: APP_AI_NAMES[app.provider],
      model: app.model,
      client: llmClient(app.provider, app.apiKey, this.fetch),
      keyId: null,
    };
  }

  /**
   * Counts one use of the app's AI against today's cap (the person's local day), in one
   * statement: the row only goes up while under the cap, so two calls can't both slip past.
   */
  private async consume(tx: Tx, userId: string, metric: AiMetric, now: Date): Promise<void> {
    const limit = await this.limit(tx, userId, metric);
    if (limit <= 0) throw new AiLimitReachedError();
    const day = await this.today(tx, userId, now);
    const counted = await tx
      .insert(aiUsageTable)
      .values({ userId, day, metric, count: 1 })
      .onConflictDoUpdate({
        target: [aiUsageTable.userId, aiUsageTable.day, aiUsageTable.metric],
        set: { count: sql`${aiUsageTable.count} + 1` },
        setWhere: sql`${aiUsageTable.count} < ${limit}`,
      })
      .returning({ count: aiUsageTable.count });
    if (counted.length === 0) throw new AiLimitReachedError();
  }

  private async limit(tx: Tx, userId: string, metric: AiMetric): Promise<number> {
    const [row] = await tx
      .select({ limit: METRIC_COLUMN[metric] })
      .from(planLimitsTable)
      .innerJoin(usersTable, eq(usersTable.plan, planLimitsTable.plan))
      .where(eq(usersTable.id, userId));
    return row?.limit ?? 0;
  }

  private async today(tx: Tx, userId: string, now: Date): Promise<string> {
    const [row] = await tx
      .select({ timezone: userSettingsTable.timezone })
      .from(userSettingsTable)
      .where(eq(userSettingsTable.userId, userId));
    try {
      return localDateKey(now, row?.timezone ?? "UTC");
    } catch {
      return localDateKey(now, "UTC");
    }
  }

  private async status(
    tx: Tx,
    userId: string,
    plan: Plan,
    catalog: Catalog[],
    keys: KeyRow[],
    now: Date,
  ): Promise<AiStatus> {
    const sorted = [...keys].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    const own = usableKey(sorted, catalog, plan);
    if (own) {
      return {
        plan,
        available: true,
        source: "own",
        provider: own.key.provider,
        model: modelFor(own.key, own.catalog),
        reason: null,
        chat: null,
      };
    }
    const app = plan === "pro" ? this.appAi() : null;
    if (!app) {
      return {
        plan,
        available: false,
        source: null,
        provider: null,
        model: null,
        reason: plan === "pro" ? "not_configured" : "add_key",
        chat: null,
      };
    }
    const day = await this.today(tx, userId, now);
    const [used] = await tx
      .select({ count: aiUsageTable.count })
      .from(aiUsageTable)
      .where(
        and(
          eq(aiUsageTable.userId, userId),
          eq(aiUsageTable.day, day),
          eq(aiUsageTable.metric, "chat"),
        ),
      );
    return {
      plan,
      available: true,
      source: "app",
      provider: app.provider,
      model: app.model,
      reason: null,
      chat: { used: used?.count ?? 0, limit: await this.limit(tx, userId, "chat") },
    };
  }
}

function standardModel(catalog: Catalog): AiCatalogModel | undefined {
  return catalog.models.find((m) => m.tier === "standard") ?? catalog.models[0];
}

function modelFor(key: KeyRow, catalog: Catalog): string {
  const chosen = key.model && catalog.models.find((m) => m.id === key.model);
  return chosen ? chosen.id : (standardModel(catalog)?.id ?? "");
}

function allowedModel(catalog: Catalog, model: string): string {
  if (!catalog.models.some((m) => m.id === model)) {
    throw new ValidationError("model not allowed", "Choose one of the models listed.");
  }
  return model;
}

/** The newest key whose provider is enabled and allowed on the person's plan. */
function usableKey(keys: KeyRow[], catalog: Catalog[], plan: Plan) {
  for (const key of keys) {
    const c = catalog.find((x) => x.provider === key.provider);
    if (c && (c.requiredPlan === "free" || plan === "pro")) return { key, catalog: c };
  }
  return null;
}

function keyInfo(row: KeyRow, catalog: Catalog): AiKeyInfo {
  return {
    last4: row.last4,
    model: modelFor(row, catalog),
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  };
}
