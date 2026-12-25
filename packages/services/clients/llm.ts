/**
 * One interface over the AI providers (T5.1, ARCHITECTURE §9.1), called with plain
 * `fetch` (no vendor SDKs, D92). Keys are passed in per call by AiService, which
 * decrypts them in memory; nothing here stores or logs a key, a prompt or a reply.
 */
import type { AiProvider } from "@repo/database/schema";
import { createAnthropicClient } from "./anthropic";
import { createGeminiClient } from "./gemini";
import { createOpenAiClient } from "./openai";

export type LlmMessage = { role: "user" | "assistant"; content: string };

export type CompleteRequest = {
  model: string;
  system?: string;
  messages: LlmMessage[];
  maxTokens?: number;
  /** Ask for JSON matching this schema (providers that can't enforce it are told in the prompt). */
  json?: { name: string; schema: Record<string, unknown> };
};

export type CompleteResult = {
  text: string;
  usage: { inputTokens: number; outputTokens: number };
};

export interface LlmClient {
  readonly provider: AiProvider;
  /** A minimal signed-in call (list models). Throws LlmError when the key doesn't work. */
  checkKey(): Promise<void>;
  complete(request: CompleteRequest): Promise<CompleteResult>;
}

/**
 * Why a provider call failed, without the key or the provider's message text:
 * - auth: the key was refused (401/403, or Gemini's 400 for a bad key);
 * - rate_limited: 429 (too many calls, or no credit left);
 * - bad_request: the request itself was refused (unknown model, too long, …);
 * - unavailable: timeout, network or 5xx.
 */
export class LlmError extends Error {
  constructor(
    readonly kind: "auth" | "rate_limited" | "bad_request" | "unavailable",
    readonly status: number | null,
  ) {
    super(`AI provider call failed: ${kind}${status ? ` (${status})` : ""}`);
    this.name = "LlmError";
  }
}

/** Timeouts: checking a key must be quick (ARCHITECTURE §9.1); answers may take longer. */
export const CHECK_TIMEOUT_MS = 5_000;
export const CALL_TIMEOUT_MS = 60_000;

export type Fetch = typeof fetch;

/** fetch with a timeout, mapping failures to LlmError; returns the parsed JSON body. */
export async function requestJson<T>(
  fetchImpl: Fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  isAuthError: (status: number, body: unknown) => boolean = (status) =>
    status === 401 || status === 403,
): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new LlmError("unavailable", null);
  }
  const body: unknown = await res.json().catch(() => null);
  if (res.ok) return body as T;
  if (isAuthError(res.status, body)) throw new LlmError("auth", res.status);
  if (res.status === 429) throw new LlmError("rate_limited", res.status);
  if (res.status >= 500) throw new LlmError("unavailable", res.status);
  throw new LlmError("bad_request", res.status);
}

/** A client for a provider and key. */
export function llmClient(provider: AiProvider, apiKey: string, fetchImpl: Fetch = fetch) {
  switch (provider) {
    case "openai":
      return createOpenAiClient(apiKey, fetchImpl);
    case "gemini":
      return createGeminiClient(apiKey, fetchImpl);
    case "anthropic":
      return createAnthropicClient(apiKey, fetchImpl);
  }
}

/** Instructions for providers that can't enforce a JSON schema themselves. */
export function jsonInstruction(schema: Record<string, unknown>): string {
  return `Reply with one JSON object only, no other text, matching this JSON Schema:\n${JSON.stringify(schema)}`;
}