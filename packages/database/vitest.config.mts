import { defineConfig } from "vitest/config";
import { testDatabaseEnv } from "./test-urls.mjs";

export const TEST_DB = "onedesk_test_database";

export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**"],
    globalSetup: ["./vitest.global-setup.ts"],
    // Tests share one database: run files one after another.
    fileParallelism: false,
    // Database tests on a slower machine (Windows, every package at once) can pass 5 s,
    // Vitest's default; a real hang still fails.
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: { NODE_ENV: "test", TEST_DB, ...testDatabaseEnv(TEST_DB) },
  },
});
