import { defineConfig } from "vitest/config";
import { testDatabaseEnv } from "@repo/database/test-urls.mjs";
import { testServicesEnv } from "@repo/services/test-env.mjs";

const TEST_DB = "onedesk_test_api";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    globalSetup: ["./vitest.global-setup.ts"],
    setupFiles: ["./vitest.setup.ts"],
    fileParallelism: false,
    env: {
      NODE_ENV: "test",
      TEST_DB,
      ...testServicesEnv,
      // Vite sets process.env.BASE_URL = "/"; our BASE_URL must be a full URL.
      BASE_URL: "http://localhost:8000",
      ...testDatabaseEnv(TEST_DB),
    },
  },
});
