/** Per-worker setup, before the server imports @repo/services env. */
import { installTestAuthEnv } from "@repo/services/testing";

installTestAuthEnv();
