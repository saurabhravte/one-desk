/**
 * AES-256-GCM for secrets we store ourselves (users' own AI keys). SECURITY §5.
 *
 * - A random 12-byte IV per encryption, 16-byte auth tag.
 * - AAD binds a ciphertext to its row: `${userId}:${provider}:v${keyVersion}`, so a value
 *   copied to another user/provider (or relabelled with another key version) fails.
 * - Keyring: the current key (ENCRYPTION_KEY + ENCRYPTION_KEY_VERSION) encrypts; previous
 *   keys (ENCRYPTION_KEYS_PREVIOUS = "version:base64,…") only decrypt, during rotation.
 * - Decrypt only at call time, in memory; plaintext never leaves the calling service.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

export type Keyring = {
  current: { version: number; key: Buffer };
  previous: ReadonlyMap<number, Buffer>;
};

export type SealedSecret = {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
  keyVersion: number;
};

function decodeKey(base64: string, label: string): Buffer {
  const key = Buffer.from(base64, "base64");
  if (key.length !== KEY_BYTES) {
    throw new Error(
      `${label} must be ${KEY_BYTES} bytes, base64-encoded (got ${key.length} bytes)`,
    );
  }
  return key;
}

/** Builds a keyring from env-style strings. Throws a clear error on bad input. */
export function createKeyring(input: {
  key: string;
  version: number;
  previous?: string | undefined;
}): Keyring {
  if (!Number.isInteger(input.version) || input.version < 1) {
    throw new Error("ENCRYPTION_KEY_VERSION must be a positive integer");
  }
  const previous = new Map<number, Buffer>();
  for (const entry of (input.previous ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean)) {
    const separator = entry.indexOf(":");
    const version = Number(entry.slice(0, separator));
    if (separator < 1 || !Number.isInteger(version) || version < 1) {
      throw new Error('ENCRYPTION_KEYS_PREVIOUS entries look like "1:<base64 key>"');
    }
    if (version === input.version) {
      throw new Error("ENCRYPTION_KEYS_PREVIOUS must not repeat the current key version");
    }
    previous.set(
      version,
      decodeKey(entry.slice(separator + 1), `ENCRYPTION_KEYS_PREVIOUS v${version}`),
    );
  }
  return {
    current: { version: input.version, key: decodeKey(input.key, "ENCRYPTION_KEY") },
    previous,
  };
}

/** AAD for a stored AI key. */
export function aiKeyAad(userId: string, provider: string, keyVersion: number): string {
  return `${userId}:${provider}:v${keyVersion}`;
}

export function encryptSecret(
  plaintext: string,
  aadFor: (keyVersion: number) => string,
  keyring: Keyring,
): SealedSecret {
  const { version, key } = keyring.current;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(aadFor(version), "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return { ciphertext, iv, authTag: cipher.getAuthTag(), keyVersion: version };
}

export function decryptSecret(
  sealed: SealedSecret,
  aadFor: (keyVersion: number) => string,
  keyring: Keyring,
): string {
  const key =
    sealed.keyVersion === keyring.current.version
      ? keyring.current.key
      : keyring.previous.get(sealed.keyVersion);
  if (!key) {
    throw new Error(`No encryption key for version ${sealed.keyVersion}`);
  }
  if (sealed.iv.length !== IV_BYTES || sealed.authTag.length !== TAG_BYTES) {
    throw new Error("Malformed sealed secret");
  }
  const decipher = createDecipheriv(ALGORITHM, key, sealed.iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(aadFor(sealed.keyVersion), "utf8"));
  decipher.setAuthTag(sealed.authTag);
  // Throws "Unsupported state or unable to authenticate data" on any tampering.
  return Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()]).toString("utf8");
}

/** True when the secret was sealed with an older key and should be re-encrypted. */
export function needsRotation(sealed: Pick<SealedSecret, "keyVersion">, keyring: Keyring): boolean {
  return sealed.keyVersion !== keyring.current.version;
}

/** Re-encrypts with the current key (used by `pnpm keys:rotate`). */
export function rotateSecret(
  sealed: SealedSecret,
  aadFor: (keyVersion: number) => string,
  keyring: Keyring,
): SealedSecret {
  return encryptSecret(decryptSecret(sealed, aadFor, keyring), aadFor, keyring);
}

/** Last 4 characters for display ("•••• abcd"); never more. */
export function lastFour(secret: string): string {
  return secret.slice(-4);
}
