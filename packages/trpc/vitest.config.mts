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
    env: {
      NODE_ENV: "test",
      TEST_DB,
      ...testServicesEnv,
      ...testDatabaseEnv(TEST_DB),
    },
  },
});
