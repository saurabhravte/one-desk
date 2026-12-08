import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "~": import.meta.dirname },
  },
  // tsconfig says `jsx: "preserve"` (Next compiles JSX); tests need it compiled.
  oxc: {
    jsx: { runtime: "automatic" },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", ".next/**"],
    env: {
      NEXT_PUBLIC_API_URL: "http://api.test/trpc",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_b25lZGVzay50ZXN0JA",
    },
  },
});
