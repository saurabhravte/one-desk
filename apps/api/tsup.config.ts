import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["./src/index.ts"],
  // Bundle the workspace packages (@repo/*) AND their third-party dependencies.
  // With pnpm's isolated node_modules, a dependency of @repo/logger (e.g. winston)
  // is not resolvable from apps/api/dist at runtime, so it must be bundled.
  noExternal: [/^@repo\//, /.*/],
  // Optional native add-ons that are loaded lazily inside try/catch.
  external: ["pg-native"],
  splitting: false,
  // Some bundled ESM packages (Corsair) read import.meta.url, which is empty in a CommonJS
  // bundle and crashed the server at start. The shim fills it from __filename.
  shims: true,
  bundle: true,
  platform: "node",
  target: "node26",
  outDir: "./dist",
  clean: true,
  env: { IS_SERVER_BUILD: "true" },
  loader: { ".json": "copy" },
  minify: true,
  sourcemap: false,
});
