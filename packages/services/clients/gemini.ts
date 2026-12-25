/** Google Gemini over its REST API (generateContent). See clients/llm.ts. */
import {
  CALL_TIMEOUT_MS,
  CHECK_TIMEOUT_MS,
  requestJson,
  type CompleteRequest,
  type Fetch,
  type LlmClient,
} from "./llm";

const BASE = "https://generativelanguage.googleapis.com/v1beta";

type GenerateBody = {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
};

/** Gemini answers a bad key with 400 API_KEY_INVALID, not 401. */
function isAuthError(status: number, body: unknown): boolean {
  if (status === 401 || status === 403) return true;
  const reason = JSON.stringify(body ?? "");
  return status === 400 && /API_KEY_INVALID|API key not valid/i.test(reason);
}

export function createGeminiClient(apiKey: string, fetchImpl: Fetch): LlmClient {
  const headers = { "x-goog-api-key": apiKey, "content-type": "application/json" };
  return {
    provider: "gemini",
    async checkKey() {
      await requestJson(
        fetchImpl,
        `${BASE}/models?pageSize=1`,
        { headers },
        CHECK_TIMEOUT_MS,
        isAuthError,
      );
    },
    async complete(req: CompleteRequest) {
      const body = {
        ...(req.system ? { systemInstruction: { parts: [{ text: req.system }] } } : {}),
        contents: req.messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        generationConfig: {
          maxOutputTokens: req.maxTokens ?? 1024,
          ...(req.json
            ? { responseMimeType: "application/json", responseJsonSchema: req.json.schema }
            : {}),
        },
      };
      const res = await requestJson<GenerateBody>(
        fetchImpl,
        `${BASE}/models/${encodeURIComponent(req.model)}:generateContent`,
        { method: "POST", headers, body: JSON.stringify(body) },
        CALL_TIMEOUT_MS,
        isAuthError,
      );
      const text = (res.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
      return {
        text,
        usage: {
          inputTokens: res.usageMetadata?.promptTokenCount ?? 0,
          outputTokens: res.usageMetadata?.candidatesTokenCount ?? 0,
        },
      };
    },
  };
}