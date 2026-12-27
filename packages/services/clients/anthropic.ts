/** Anthropic (Claude) over its REST API (Messages). See clients/llm.ts. */
import {
  CALL_TIMEOUT_MS,
  CHECK_TIMEOUT_MS,
  jsonInstruction,
  LlmError,
  requestJson,
  requestSse,
  sseJson,
  type CompleteRequest,
  type Fetch,
  type LlmClient,
} from "./llm";

const BASE = "https://api.anthropic.com/v1";
/** Current API version (platform.claude.com/docs/en/api/versioning, checked 2026-12-25). */
export const ANTHROPIC_VERSION = "2026-10-21";

function messagesBody(req: CompleteRequest) {
  const system = [req.system, req.json ? jsonInstruction(req.json.schema) : undefined]
    .filter(Boolean)
    .join("\n\n");
  return {
    model: req.model,
    max_tokens: req.maxTokens ?? 1024,
    ...(system ? { system } : {}),
    messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
  };
}

type StreamEvent = {
  type?: string;
  delta?: { type?: string; text?: string };
  message?: { usage?: { input_tokens?: number } };
  usage?: { output_tokens?: number };
};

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
    async stream(req, onText) {
      let text = "";
      const usage = { inputTokens: 0, outputTokens: 0 };
      await requestSse(
        fetchImpl,
        `${BASE}/messages`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ ...messagesBody(req), stream: true }),
        },
        CALL_TIMEOUT_MS,
        (_event, data) => {
          const e = sseJson<StreamEvent>(data);
          if (!e) return;
          if (e.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text) {
            text += e.delta.text;
            onText(e.delta.text);
          } else if (e.type === "message_start") {
            usage.inputTokens = e.message?.usage?.input_tokens ?? 0;
          } else if (e.type === "message_delta") {
            usage.outputTokens = e.usage?.output_tokens ?? usage.outputTokens;
          } else if (e.type === "error") {
            throw new LlmError("unavailable", null);
          }
        },
      );
      return { text, usage };
    },
    async complete(req: CompleteRequest) {
      const body = messagesBody(req);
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
