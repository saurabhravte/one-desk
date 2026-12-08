/** Per-worker setup, before any test imports @repo/services env. */
import { installTestAuthEnv } from "@repo/services/testing";

installTestAuthEnv();
