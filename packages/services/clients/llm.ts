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

export type EmbedResult = {
  vectors: number[][];
  /** Vectors from different models can't be compared, so this is stored with them. */
  model: string;
  usage: { inputTokens: number };
};

export interface LlmClient {
  readonly provider: AiProvider;
  /** A minimal signed-in call (list models). Throws LlmError when the key doesn't work. */
  checkKey(): Promise<void>;
  complete(request: CompleteRequest): Promise<CompleteResult>;
  /** Like `complete`, calling `onText` with each piece of text as it arrives (T8.3). */
  stream?(request: CompleteRequest, onText: (text: string) => void): Promise<CompleteResult>;
  /** 1,536 numbers per text, for meaning-based search (T8.7). Not offered by Claude. */
  embed?(texts: string[]): Promise<EmbedResult>;
}

/** Texts per embeddings call (both providers accept at least this many). */
export const EMBED_BATCH = 64;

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

/**
 * POST that answers with server-sent events: calls `onEvent(event, data)` for each
 * event, with the same error mapping as `requestJson` when the answer isn't OK.
 */
export async function requestSse(
  fetchImpl: Fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  onEvent: (event: string | null, data: string) => void,
  isAuthError: (status: number, body: unknown) => boolean = (status) =>
    status === 401 || status === 403,
): Promise<void> {
  let res: Response;
  try {
    res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new LlmError("unavailable", null);
  }
  if (!res.ok || !res.body) {
    const body: unknown = await res.json().catch(() => null);
    if (isAuthError(res.status, body)) throw new LlmError("auth", res.status);
    if (res.status === 429) throw new LlmError("rate_limited", res.status);
    if (res.status >= 500 || !res.body) throw new LlmError("unavailable", res.status);
    throw new LlmError("bad_request", res.status);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const flush = (block: string) => {
    let event: string | null = null;
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    if (data.length) onEvent(event, data.join("\n"));
  };
  try {
    for (; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let cut: number;
      while ((cut = buffer.indexOf("\n\n")) >= 0) {
        flush(buffer.slice(0, cut));
        buffer = buffer.slice(cut + 2);
      }
    }
  } catch (error) {
    if (error instanceof LlmError) throw error;
    throw new LlmError("unavailable", null);
  }
  if (buffer.trim()) flush(buffer);
}

/** Parses one event's JSON; a broken chunk is skipped rather than failing the reply. */
export function sseJson<T>(data: string): T | null {
  if (data === "[DONE]") return null;
  try {
    return JSON.parse(data) as T;
  } catch {
    return null;
  }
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