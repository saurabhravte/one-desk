/** Google Gemini over its REST API (generateContent). See clients/llm.ts. */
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

const BASE = "https://generativelanguage.googleapis.com/v1beta";

/** Gemini's embeddings model, asked for 1,536 numbers like OpenAI's. */
export const GEMINI_EMBED_MODEL = "gemini-embedding-001";

function generateBody(req: CompleteRequest) {
  return {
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
}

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
    async stream(req, onText) {
      let text = "";
      const usage = { inputTokens: 0, outputTokens: 0 };
      await requestSse(
        fetchImpl,
        `${BASE}/models/${encodeURIComponent(req.model)}:streamGenerateContent?alt=sse`,
        { method: "POST", headers, body: JSON.stringify(generateBody(req)) },
        CALL_TIMEOUT_MS,
        (_event, data) => {
          const chunk = sseJson<GenerateBody>(data);
          if (!chunk) return;
          const piece = (chunk.candidates?.[0]?.content?.parts ?? [])
            .map((p) => p.text ?? "")
            .join("");
          if (piece) {
            text += piece;
            onText(piece);
          }
          if (chunk.usageMetadata) {
            usage.inputTokens = chunk.usageMetadata.promptTokenCount ?? usage.inputTokens;
            usage.outputTokens = chunk.usageMetadata.candidatesTokenCount ?? usage.outputTokens;
          }
        },
        isAuthError,
      );
      return { text, usage };
    },
    async embed(texts) {
      const res = await requestJson<{ embeddings?: { values?: number[] }[] }>(
        fetchImpl,
        `${BASE}/models/${GEMINI_EMBED_MODEL}:batchEmbedContents`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            requests: texts.map((text) => ({
              model: `models/${GEMINI_EMBED_MODEL}`,
              content: { parts: [{ text }] },
              outputDimensionality: 1536,
            })),
          }),
        },
        CALL_TIMEOUT_MS,
        isAuthError,
      );
      const vectors = (res.embeddings ?? []).map((e) => e.values ?? []);
      if (vectors.length !== texts.length) throw new LlmError("unavailable", null);
      return { vectors, model: `${GEMINI_EMBED_MODEL}@1536`, usage: { inputTokens: 0 } };
    },
    async complete(req: CompleteRequest) {
      const body = generateBody(req);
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
