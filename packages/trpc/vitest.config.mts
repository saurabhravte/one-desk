import { defineConfig } from "vitest/config";
import { testDatabaseEnv } from "@repo/database/test-urls.mjs";
import { testServicesEnv } from "@repo/services/test-env.mjs";

const TEST_DB = "onedesk_test_trpc";

export default defineConfig({
  test: {
    environment: "node",
    include: ["server/**/*.test.ts"],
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
