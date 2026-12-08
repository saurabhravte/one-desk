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
    env: {
      NODE_ENV: "test",
      TEST_DB,
      ...testServicesEnv,
      ...testDatabaseEnv(TEST_DB),
    },
  },
});
