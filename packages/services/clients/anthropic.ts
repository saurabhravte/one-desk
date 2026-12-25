/** Anthropic (Claude) over its REST API (Messages). See clients/llm.ts. */
import {
  CALL_TIMEOUT_MS,
  CHECK_TIMEOUT_MS,
  jsonInstruction,
  requestJson,
  type CompleteRequest,
  type Fetch,
  type LlmClient,
} from "./llm";

const BASE = "https://api.anthropic.com/v1";
/** Current API version (platform.claude.com/docs/en/api/versioning, checked 2026-12-25). */
export const ANTHROPIC_VERSION = "2026-10-21";

type MessagesBody = {
  content?: { type?: string; text?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number };
};

export function createAnthropicClient(apiKey: string, fetchImpl: Fetch): LlmClient {
  const headers = {
    authorization: `Bearer ${apiKey}`,
    "anthropic-version": ANTHROPIC_VERSION,
    "content-type": "application/json",
  };
  return {
    provider: "anthropic",
    async checkKey() {
      await requestJson(fetchImpl, `${BASE}/models?limit=1`, { headers }, CHECK_TIMEOUT_MS);
    },
    async complete(req: CompleteRequest) {
      const system = [req.system, req.json ? jsonInstruction(req.json.schema) : undefined]
        .filter(Boolean)
        .join("\n\n");
      const body = {
        model: req.model,
        max_tokens: req.maxTokens ?? 1024,
        ...(system ? { system } : {}),
        messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
      };
      const res = await requestJson<MessagesBody>(
        fetchImpl,
        `${BASE}/messages`,
        { method: "POST", headers, body: JSON.stringify(body) },
        CALL_TIMEOUT_MS,
      );
      const text = (res.content ?? [])
        .filter((c) => c.type === "text")
        .map((c) => c.text ?? "")
        .join("");
      return {
        text,
        usage: {
          inputTokens: res.usage?.input_tokens ?? 0,
          outputTokens: res.usage?.output_tokens ?? 0,
        },
      };
    },
  };
}