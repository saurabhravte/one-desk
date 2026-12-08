import { env } from "../env";
import { createKeyring, type Keyring } from "./crypto";

/** The app keyring from ENCRYPTION_KEY / _VERSION / _KEYS_PREVIOUS (validated at boot). */
export const appKeyring: Keyring = createKeyring({
  key: env.ENCRYPTION_KEY,
  version: env.ENCRYPTION_KEY_VERSION,
  previous: env.ENCRYPTION_KEYS_PREVIOUS,
});
