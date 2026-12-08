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
    env: { NODE_ENV: "test", TEST_DB, ...testDatabaseEnv(TEST_DB) },
  },
});
