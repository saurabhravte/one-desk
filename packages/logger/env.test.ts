import { describe, expect, it } from "vitest";
import { parseLoggerEnv } from "./env";

describe("parseLoggerEnv", () => {
  it("rejects the old 'prod' value with a clear message", () => {
    expect(() => parseLoggerEnv({ NODE_ENV: "prod" })).toThrow(/@repo\/logger[\s\S]*NODE_ENV/);
  });

  it("accepts development, test and production", () => {
    for (const NODE_ENV of ["development", "test", "production"]) {
      expect(parseLoggerEnv({ NODE_ENV }).NODE_ENV).toBe(NODE_ENV);
    }
  });
});
