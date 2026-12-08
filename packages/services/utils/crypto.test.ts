import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  aiKeyAad,
  createKeyring,
  decryptSecret,
  encryptSecret,
  lastFour,
  needsRotation,
  rotateSecret,
} from "./crypto";

const key = () => randomBytes(32).toString("base64");
const userId = "6f1c2c7e-8c43-4c86-9a1e-0f1d2b3c4d5e";
const aad = (v: number) => aiKeyAad(userId, "openai", v);

describe("AES-256-GCM secrets", () => {
  const keyring = createKeyring({ key: key(), version: 1 });

  it("round-trips and never stores the plaintext", () => {
    const sealed = encryptSecret("sk-proj-example-secret", aad, keyring);
    expect(sealed.ciphertext.toString("utf8")).not.toContain("sk-proj");
    expect(sealed.iv).toHaveLength(12);
    expect(sealed.authTag).toHaveLength(16);
    expect(sealed.keyVersion).toBe(1);
    expect(decryptSecret(sealed, aad, keyring)).toBe("sk-proj-example-secret");
  });

  it("uses a fresh IV every time", () => {
    const a = encryptSecret("same", aad, keyring);
    const b = encryptSecret("same", aad, keyring);
    expect(a.iv.equals(b.iv)).toBe(false);
    expect(a.ciphertext.equals(b.ciphertext)).toBe(false);
  });

  it("fails with the wrong AAD (another user or provider)", () => {
    const sealed = encryptSecret("secret", aad, keyring);
    expect(() =>
      decryptSecret(
        sealed,
        (v) => aiKeyAad("00000000-0000-4000-8000-000000000000", "openai", v),
        keyring,
      ),
    ).toThrow();
    expect(() => decryptSecret(sealed, (v) => aiKeyAad(userId, "gemini", v), keyring)).toThrow();
  });

  it("fails when the ciphertext or auth tag is tampered with", () => {
    const sealed = encryptSecret("secret", aad, keyring);
    const tag = Buffer.from(sealed.authTag);
    tag[0] = (tag[0] ?? 0) ^ 0xff;
    expect(() => decryptSecret({ ...sealed, authTag: tag }, aad, keyring)).toThrow();
    const body = Buffer.from(sealed.ciphertext);
    body[0] = (body[0] ?? 0) ^ 0xff;
    expect(() => decryptSecret({ ...sealed, ciphertext: body }, aad, keyring)).toThrow();
  });

  it("rotates: old versions decrypt with a previous key and re-encrypt with the current one", () => {
    const oldKey = key();
    const v1 = createKeyring({ key: oldKey, version: 1 });
    const sealed = encryptSecret("rotate-me", aad, v1);

    const v2 = createKeyring({ key: key(), version: 2, previous: `1:${oldKey}` });
    expect(needsRotation(sealed, v2)).toBe(true);
    expect(decryptSecret(sealed, aad, v2)).toBe("rotate-me");

    const rotated = rotateSecret(sealed, aad, v2);
    expect(rotated.keyVersion).toBe(2);
    expect(needsRotation(rotated, v2)).toBe(false);
    // Once the old key is removed, only the rotated value still decrypts.
    const v2only = createKeyring({
      key: Buffer.from(v2.current.key).toString("base64"),
      version: 2,
    });
    expect(decryptSecret(rotated, aad, v2only)).toBe("rotate-me");
    expect(() => decryptSecret(sealed, aad, v2only)).toThrow(/No encryption key for version 1/);
  });

  it("rejects bad key material with a clear message", () => {
    expect(() => createKeyring({ key: "short", version: 1 })).toThrow(/32 bytes/);
    expect(() => createKeyring({ key: key(), version: 0 })).toThrow(/positive integer/);
    expect(() => createKeyring({ key: key(), version: 2, previous: "nope" })).toThrow(
      /"1:<base64 key>"/,
    );
  });

  it("shows only the last four characters", () => {
    expect(lastFour("sk-proj-abcdWXYZ")).toBe("WXYZ");
  });
});
