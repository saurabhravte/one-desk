/** OpenAI over its REST API (Responses API). See clients/llm.ts. */
import {
  CALL_TIMEOUT_MS,
  CHECK_TIMEOUT_MS,
  LlmError,
  requestJson,
  requestSse,
  sseJson,
  type CompleteRequest,
  type Fetch,
  type LlmClient,
} from "./llm";

/** The embeddings model (1,536 numbers, the size `embeddings.embedding` holds). */
export const OPENAI_EMBED_MODEL = "text-embedding-3-small";

const BASE = "https://api.openai.com/v1";

function responsesBody(req: CompleteRequest) {
  return {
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
}

type StreamEvent = {
  type?: string;
  delta?: string;
  response?: { usage?: { input_tokens?: number; output_tokens?: number } };
};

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
    async stream(req, onText) {
      let text = "";
      const usage = { inputTokens: 0, outputTokens: 0 };
      await requestSse(
        fetchImpl,
        `${BASE}/responses`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ ...responsesBody(req), stream: true }),
        },
        CALL_TIMEOUT_MS,
        (_event, data) => {
          const e = sseJson<StreamEvent>(data);
          if (!e) return;
          if (e.type === "response.output_text.delta" && e.delta) {
            text += e.delta;
            onText(e.delta);
          } else if (e.type === "response.completed") {
            usage.inputTokens = e.response?.usage?.input_tokens ?? 0;
            usage.outputTokens = e.response?.usage?.output_tokens ?? 0;
          } else if (e.type === "response.failed" || e.type === "error") {
            throw new LlmError("unavailable", null);
          }
        },
      );
      return { text, usage };
    },
    async embed(texts) {
      const res = await requestJson<{
        data?: { embedding?: number[] }[];
        usage?: { prompt_tokens?: number };
      }>(
        fetchImpl,
        `${BASE}/embeddings`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ model: OPENAI_EMBED_MODEL, input: texts }),
        },
        CALL_TIMEOUT_MS,
      );
      const vectors = (res.data ?? []).map((d) => d.embedding ?? []);
      if (vectors.length !== texts.length) throw new LlmError("unavailable", null);
      return {
        vectors,
        model: OPENAI_EMBED_MODEL,
        usage: { inputTokens: res.usage?.prompt_tokens ?? 0 },
      };
    },
    async complete(req: CompleteRequest) {
      const body = responsesBody(req);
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
