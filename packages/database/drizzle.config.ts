import "dotenv/config";
import { defineConfig } from "drizzle-kit";
import { migrationUrl } from "./migration-url";

// Migrations run as `app_migrator` (owns the schema). Run `db:init` once first
// (roles + extensions, as a superuser): docker compose does it on first start.
export default defineConfig({
  out: "./drizzle",
  schema: "./schema.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: migrationUrl(),
  },
  strict: true,
  verbose: true,
});
