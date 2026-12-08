/** Per-worker setup, before any test imports env.ts. See testing.ts. */
import { installTestAuthEnv } from "./testing";

installTestAuthEnv();
