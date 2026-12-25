/** OpenAI over its REST API (Responses API). See clients/llm.ts. */
import {
  CALL_TIMEOUT_MS,
  CHECK_TIMEOUT_MS,
  requestJson,
  type CompleteRequest,
  type Fetch,
  type LlmClient,
} from "./llm";

const BASE = "https://api.openai.com/v1";

type ResponsesBody = {
  output?: { type?: string; content?: { type?: string; text?: string }[] }[];
  usage?: { input_tokens?: number; output_tokens?: number };
};

export function createOpenAiClient(apiKey: string, fetchImpl: Fetch): LlmClient {
  const headers = { authorization: `Bearer ${apiKey}`, "content-type": "application/json" };
  return {
    provider: "openai",
    async checkKey() {
      await requestJson(fetchImpl, `${BASE}/models`, { headers }, CHECK_TIMEOUT_MS);
    },
    async complete(req: CompleteRequest) {
      const body = {
        model: req.model,
        ...(req.system ? { instructions: req.system } : {}),
        input: req.messages.map((m) => ({ role: m.role, content: m.content })),
        max_output_tokens: req.maxTokens ?? 1024,
        ...(req.json
          ? {
            text: {
              format: {
                type: "json_schema",
                name: req.json.name,
                schema: req.json.schema,
                strict: true,
              },
            },
          }
          : {}),
      };
      const res = await requestJson<ResponsesBody>(
        fetchImpl,
        `${BASE}/responses`,
        { method: "POST", headers, body: JSON.stringify(body) },
        CALL_TIMEOUT_MS,
      );
      const text = (res.output ?? [])
        .filter((o) => o.type === "message")
        .flatMap((o) => o.content ?? [])
        .filter((c) => c.type === "output_text")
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