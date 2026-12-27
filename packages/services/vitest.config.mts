import { defineConfig } from "vitest/config";
import { testDatabaseEnv } from "@repo/database/test-urls.mjs";
import { testServicesEnv } from "./test-env.mjs";

const TEST_DB = "onedesk_test_services";

export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**"],
    globalSetup: ["./vitest.global-setup.ts"],
    setupFiles: ["./vitest.setup.ts"],
    fileParallelism: false,
    // Database tests on a slower machine (Windows, every package at once) can pass 5 s,
    // Vitest's default; a real hang still fails.
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: {
      NODE_ENV: "test",
      TEST_DB,
      ...testServicesEnv,
      ...testDatabaseEnv(TEST_DB),
    },
  },
});
