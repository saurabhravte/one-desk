import { describe, expect, it } from "vitest";
import { parseApiEnv } from "./env";

const base = { WEB_URL: "http://localhost:3000" };

describe("parseApiEnv", () => {
  it("fails fast and names the missing variable", () => {
    expect(() => parseApiEnv({})).toThrow(/WEB_URL/);
    expect(() => parseApiEnv({})).toThrow(/Invalid environment variables for @repo\/api/);
  });

  it("only accepts development, test or production", () => {
    expect(() => parseApiEnv({ ...base, NODE_ENV: "prod" })).toThrow(/NODE_ENV/);
    for (const NODE_ENV of ["development", "test", "production"]) {
      expect(parseApiEnv({ ...base, NODE_ENV }).NODE_ENV).toBe(NODE_ENV);
    }
  });

  it("coerces PORT and defaults it to 8000", () => {
    expect(parseApiEnv(base).PORT).toBe(8000);
    expect(parseApiEnv({ ...base, PORT: "9001" }).PORT).toBe(9001);
    expect(() => parseApiEnv({ ...base, PORT: "not-a-port" })).toThrow(/PORT/);
  });

  it("turns Scalar docs on in development and off in production by default", () => {
    expect(parseApiEnv({ ...base, NODE_ENV: "development" }).SCALAR_DOCS_ENABLED).toBe(true);
    expect(parseApiEnv({ ...base, NODE_ENV: "production" }).SCALAR_DOCS_ENABLED).toBe(false);
    expect(
      parseApiEnv({ ...base, NODE_ENV: "production", SCALAR_DOCS_ENABLED: "true" })
        .SCALAR_DOCS_ENABLED,
    ).toBe(true);
  });
});
