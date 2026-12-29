/** Corsair (T2.1) and built-in AI (D120) settings: checked at start, so mistakes surface early. */
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseServicesEnv } from "./env";

const base = { ...process.env } as Record<string, string | undefined>;
const kek = randomBytes(32).toString("base64");
const corsair = {
  CORSAIR_KEK: kek,
  CORSAIR_API_KEY: "ck_dev_abc123",
  CORSAIR_SIGNING_SECRET: "a-long-enough-signing-secret",
};

describe("Corsair settings", () => {
  it("are optional: the app runs without them", () => {
    const env = parseServicesEnv({
      ...base,
      CORSAIR_KEK: undefined,
      CORSAIR_API_KEY: undefined,
      CORSAIR_SIGNING_SECRET: undefined,
    });
    expect(env.CORSAIR_KEK).toBeUndefined();
    expect(env.CORSAIR_OAUTH_MODE).toBe("managed");
  });

  it("treat empty values from .env.example (KEY=) as not set", () => {
    const env = parseServicesEnv({
      ...base,
      MOBILE_DEEP_LINK_SCHEME: "",
      CLERK_JWT_AUDIENCE: "",
      CORSAIR_KEK: "",
      CORSAIR_API_KEY: " ",
      CORSAIR_SIGNING_SECRET: "",
      CORSAIR_DELIVERY_URL: "",
    });
    expect(env.CORSAIR_KEK).toBeUndefined();
    expect(env.CLERK_JWT_AUDIENCE).toBeUndefined();
    expect(env.MOBILE_DEEP_LINK_SCHEME).toBeUndefined();
  });

  it("accept all three together", () => {
    expect(parseServicesEnv({ ...base, ...corsair }).CORSAIR_API_KEY).toBe("ck_dev_abc123");
  });

  it("accept an ngrok delivery URL for development", () => {
    const env = parseServicesEnv({
      ...base,
      ...corsair,
      CORSAIR_DELIVERY_URL: "https://abc.ngrok-free.app/api/corsair",
    });
    expect(env.CORSAIR_DELIVERY_URL).toBe("https://abc.ngrok-free.app/api/corsair");
  });

  it("refuse a partial set", () => {
    expect(() => parseServicesEnv({ ...base, CORSAIR_KEK: kek })).toThrow(
      /together, or none of them/,
    );
  });

  it.each([
    [{ CORSAIR_KEK: "c2hvcnQ=" }, /at least 32 random bytes/],
    [{ CORSAIR_API_KEY: "sk_live_x" }, /ck_dev_ or ck_prod_/],
    [{ CORSAIR_KEK: base.ENCRYPTION_KEY }, /must differ from ENCRYPTION_KEY/],
    [{ NODE_ENV: "production" }, /ck_prod_ key in production/],
    [{ CORSAIR_OAUTH_MODE: "other" }, /CORSAIR_OAUTH_MODE/],
    [{ CORSAIR_DELIVERY_URL: "https://abc.ngrok-free.app/webhooks" }, /must end in \/api\/corsair/],
  ])("refuse %o", (override, message) => {
    expect(() => parseServicesEnv({ ...base, ...corsair, ...override })).toThrow(message);
  });
});

describe("Built-in AI settings (D120)", () => {
  const noAi = {
    ...base,
    AI_APP_PROVIDER: undefined,
    AI_MODEL_DEFAULT: undefined,
    GEMINI_API_KEY: undefined,
    OPENAI_API_KEY: undefined,
  };

  it("use Gemini by default", () => {
    expect(parseServicesEnv(noAi).AI_APP_PROVIDER).toBe("gemini");
  });

  it("refuse a model from the other provider, so no call fails later", () => {
    expect(() => parseServicesEnv({ ...noAi, AI_MODEL_DEFAULT: "gpt-6-luna" })).toThrow(
      /isn't a Gemini model/,
    );
    expect(() =>
      parseServicesEnv({
        ...noAi,
        AI_APP_PROVIDER: "openai",
        AI_MODEL_DEFAULT: "gemini-3.5-flash-lite",
      }),
    ).toThrow(/isn't an OpenAI model/);
  });

  it("accept a matching model", () => {
    expect(
      parseServicesEnv({ ...noAi, AI_MODEL_DEFAULT: "gemini-3.5-flash-lite" }).AI_MODEL_DEFAULT,
    ).toBe("gemini-3.5-flash-lite");
    expect(
      parseServicesEnv({ ...noAi, AI_APP_PROVIDER: "openai", AI_MODEL_DEFAULT: "gpt-6-luna" })
        .AI_APP_PROVIDER,
    ).toBe("openai");
  });
});
