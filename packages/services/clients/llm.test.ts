/**
 * The AI clients against a fake `fetch` (T5.1): the right endpoints and headers per
 * provider, the key only ever in a header, answers read back, and failures mapped to
 * LlmError kinds without the key or the provider's text.
 */
import { describe, expect, it, vi } from "vitest";
import { ANTHROPIC_VERSION } from "./anthropic";
import { LlmError, llmClient, type Fetch } from "./llm";

const KEY = "sk-test-0123456789abcdefghij";

function fakeFetch(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  return vi.fn<Fetch>(async (input, init) => respond(String(input), init ?? {}));
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const headersOf = (init: RequestInit) => new Headers(init.headers);

describe("checking a key", () => {
  it("lists models with the key in a header, never in the address", async () => {
    for (const [provider, url, header, value] of [
      ["openai", "https://api.openai.com/v1/models", "authorization", `Bearer ${KEY}`],
      [
        "gemini",
        "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
        "x-goog-api-key",
        KEY,
      ],
      [
        "anthropic",
        "https://api.anthropic.com/v1/models?limit=1",
        "authorization",
        `Bearer ${KEY}`,
      ],
    ] as const) {
      const fetch = fakeFetch(() => json({ data: [] }));
      await llmClient(provider, KEY, fetch).checkKey();
      const [calledUrl, init] = fetch.mock.calls[0]!;
      expect(String(calledUrl)).toBe(url);
      expect(String(calledUrl)).not.toContain(KEY);
      expect(headersOf(init!).get(header)).toBe(value);
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("tells a refused key from a busy provider and from an outage", async () => {
    const kind = async (provider: "openai" | "gemini" | "anthropic", res: () => Response) =>
      llmClient(provider, KEY, fakeFetch(res))
        .checkKey()
        .then(
          () => "ok",
          (e: unknown) => (e instanceof LlmError ? e.kind : String(e)),
        );
    expect(await kind("openai", () => json({ error: { message: "bad key" } }, 401))).toBe("auth");
    // Gemini says a bad key with 400 API_KEY_INVALID.
    expect(
      await kind("gemini", () =>
        json(
          { error: { status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } },
          400,
        ),
      ),
    ).toBe("auth");
    expect(await kind("anthropic", () => json({}, 429))).toBe("rate_limited");
    expect(await kind("openai", () => json({}, 503))).toBe("unavailable");
    expect(await kind("openai", () => json({}, 404))).toBe("bad_request");
    const failing = fakeFetch(() => {
      throw new TypeError("fetch failed");
    });
    await expect(llmClient("openai", KEY, failing).checkKey()).rejects.toMatchObject({
      kind: "unavailable",
    });
  });

  it("never puts the key or the provider's message in the error", async () => {
    const error = await llmClient(
      "openai",
      KEY,
      fakeFetch(() => json({ error: { message: `bad ${KEY}` } }, 401)),
    )
      .checkKey()
      .catch((e: unknown) => e as Error);
    expect(String((error as Error).message)).not.toContain(KEY);
    expect(String((error as Error).message)).not.toContain("bad");
  });
});

describe("asking for an answer", () => {
  const request = {
    model: "m1",
    system: "Be brief.",
    messages: [{ role: "user" as const, content: "Hi" }],
    maxTokens: 50,
    json: { name: "answer", schema: { type: "object", properties: { ok: { type: "boolean" } } } },
  };

  it("OpenAI: Responses API with a strict JSON schema", async () => {
    const fetch = fakeFetch(() =>
      json({
        output: [
          { type: "reasoning" },
          { type: "message", content: [{ type: "output_text", text: '{"ok":true}' }] },
        ],
        usage: { input_tokens: 10, output_tokens: 3 },
      }),
    );
    const out = await llmClient("openai", KEY, fetch).complete(request);
    expect(out).toEqual({ text: '{"ok":true}', usage: { inputTokens: 10, outputTokens: 3 } });
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe("https://api.openai.com/v1/responses");
    expect(JSON.parse(String(init!.body))).toEqual({
      model: "m1",
      instructions: "Be brief.",
      input: [{ role: "user", content: "Hi" }],
      max_output_tokens: 50,
      text: {
        format: { type: "json_schema", name: "answer", schema: request.json.schema, strict: true },
      },
    });
  });

  it("Gemini: generateContent, with the assistant as 'model' and JSON output", async () => {
    const fetch = fakeFetch(() =>
      json({
        candidates: [{ content: { parts: [{ text: '{"ok":' }, { text: "true}" }] } }],
        usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 2 },
      }),
    );
    const out = await llmClient("gemini", KEY, fetch).complete({
      ...request,
      messages: [...request.messages, { role: "assistant", content: "Hello" }],
    });
    expect(out.text).toBe('{"ok":true}');
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/m1:generateContent",
    );
    const body = JSON.parse(String(init!.body));
    expect(body.contents.map((c: { role: string }) => c.role)).toEqual(["user", "model"]);
    expect(body.systemInstruction).toEqual({ parts: [{ text: "Be brief." }] });
    expect(body.generationConfig).toEqual({
      maxOutputTokens: 50,
      responseMimeType: "application/json",
      responseJsonSchema: request.json.schema,
    });
  });

  it("Anthropic: Messages API with the current version, JSON asked for in the system prompt", async () => {
    const fetch = fakeFetch(() =>
      json({
        content: [{ type: "text", text: '{"ok":true}' }],
        usage: { input_tokens: 5, output_tokens: 4 },
      }),
    );
    const out = await llmClient("anthropic", KEY, fetch).complete(request);
    expect(out.text).toBe('{"ok":true}');
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe("https://api.anthropic.com/v1/messages");
    expect(headersOf(init!).get("anthropic-version")).toBe(ANTHROPIC_VERSION);
    const body = JSON.parse(String(init!.body));
    expect(body.max_tokens).toBe(50);
    expect(body.system).toContain("Be brief.");
    expect(body.system).toContain("JSON Schema");
    // The new API version refuses temperature / top_p / top_k: never sent.
    expect(Object.keys(body).sort()).toEqual(["max_tokens", "messages", "model", "system"]);
  });
});
