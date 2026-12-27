/**
 * `pnpm auth:check` — finds why the API refuses your sign-in (the login loop, SETUP §7d).
 *
 * Reads the root .env (through dotenv) and checks that the web and the API use the SAME
 * Clerk application: the issuer from the publishable key, the signing key from Clerk's
 * public JWKS, the secret key against Clerk's Backend API, your clock against Clerk's,
 * WEB_URL, and the audience. Prints what to fix. Never prints a key.
 */
import { createPublicKey } from "node:crypto";

type Env = Record<string, string | undefined>;

export type Check = { ok: boolean; label: string; fix?: string };

/** `pk_test_<base64("<frontend api host>$")>` → `https://<host>` (Clerk's session issuer). */
export function issuerFromPublishableKey(key: string): string | null {
  const match = /^pk_(test|live)_(.+)$/.exec(key.trim());
  if (!match) return null;
  try {
    const host = Buffer.from(match[2]!, "base64").toString("utf8").replace(/\$$/, "");
    if (!/^[a-z0-9.-]+$/i.test(host)) return null;
    return `https://${host}`;
  } catch {
    return null;
  }
}

/** The RSA modulus of a PEM public key (to compare with Clerk's JWKS), or null. */
export function pemModulus(pem: string): string | null {
  try {
    const jwk = createPublicKey(pem.replace(/\\n/g, "\n")).export({ format: "jwk" }) as {
      n?: unknown;
    };
    return typeof jwk.n === "string" ? jwk.n : null;
  } catch {
    return null;
  }
}

const placeholder = (v: string | undefined) => !v || v.includes("REPLACE_ME");

type JwkKey = { kty?: string; n?: string; e?: string };

/** The `.env` line for a Clerk signing key (RSA JWK → one-line PEM with \n). */
export function envLineFor(key: JwkKey): string | null {
  if (key.kty !== "RSA" || !key.n || !key.e) return null;
  try {
    const pem = createPublicKey({ key: { kty: "RSA", n: key.n, e: key.e }, format: "jwk" })
      .export({ type: "spki", format: "pem" })
      .toString()
      .trim();
    return `CLERK_JWT_KEY="${pem.replace(/\r?\n/g, "\\n")}"`;
  } catch {
    return null;
  }
}
const trimSlash = (s: string) => s.replace(/\/+$/, "");

/** The checks that need no network. */
export function localChecks(env: Env): { checks: Check[]; issuer: string | null } {
  const checks: Check[] = [];
  const pk = env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  const sk = env.CLERK_SECRET_KEY;
  for (const name of [
    "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
    "CLERK_SECRET_KEY",
    "CLERK_JWT_KEY",
    "CLERK_ISSUER",
    "WEB_URL",
  ]) {
    const missing = placeholder(env[name]);
    checks.push({
      ok: !missing,
      label: `${name} is set`,
      ...(missing ? { fix: `Fill in ${name} in the root .env (SETUP §4).` } : {}),
    });
  }

  const issuer = pk ? issuerFromPublishableKey(pk) : null;
  if (pk && !placeholder(pk)) {
    checks.push({
      ok: issuer !== null,
      label: "The publishable key is readable",
      ...(issuer
        ? {}
        : { fix: "Copy NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY again from Clerk → API keys." }),
    });
  }
  if (pk && sk && !placeholder(pk) && !placeholder(sk)) {
    const same = pk.startsWith("pk_test_") === sk.startsWith("sk_test_");
    checks.push({
      ok: same,
      label: "Publishable and secret keys are both test (or both live)",
      ...(same
        ? {}
        : { fix: "Copy both keys from the same Clerk app and instance (Development)." }),
    });
  }
  if (issuer && env.CLERK_ISSUER && !placeholder(env.CLERK_ISSUER)) {
    const same = trimSlash(env.CLERK_ISSUER) === issuer;
    checks.push({
      ok: same,
      label: "CLERK_ISSUER matches the publishable key's Clerk app",
      ...(same ? {} : { fix: `Set CLERK_ISSUER=${issuer}` }),
    });
  }
  if (env.CLERK_JWT_KEY && !placeholder(env.CLERK_JWT_KEY)) {
    const ok = pemModulus(env.CLERK_JWT_KEY) !== null;
    checks.push({
      ok,
      label: "CLERK_JWT_KEY is a readable public key",
      ...(ok
        ? {}
        : {
            fix:
              'Copy the "PEM public key" from Clerk → API keys → Show JWT public key, as one line ' +
              'in double quotes with \\n for the line breaks: CLERK_JWT_KEY="-----BEGIN PUBLIC KEY-----\\nMIIB...\\n-----END PUBLIC KEY-----"',
          }),
    });
  }
  if (env.CLERK_JWT_AUDIENCE) {
    checks.push({
      ok: false,
      label: "CLERK_JWT_AUDIENCE is empty",
      fix: "Leave CLERK_JWT_AUDIENCE empty: Clerk's normal session tokens have no audience.",
    });
  }
  if (env.WEB_URL && !placeholder(env.WEB_URL)) {
    try {
      const origin = new URL(env.WEB_URL).origin;
      checks.push({
        ok: true,
        label: `Open the app at ${origin} (WEB_URL). Another port or address is refused.`,
      });
    } catch {
      checks.push({
        ok: false,
        label: "WEB_URL is a web address",
        fix: "Set WEB_URL=http://localhost:3000",
      });
    }
  }
  return { checks, issuer };
}

/** The checks against Clerk (public JWKS, Backend API with the secret key, clock). */
export async function remoteChecks(
  env: Env,
  issuer: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Check[]> {
  const checks: Check[] = [];
  const mine =
    env.CLERK_JWT_KEY && !placeholder(env.CLERK_JWT_KEY) ? pemModulus(env.CLERK_JWT_KEY) : null;
  /** The signing keys of the publishable key's Clerk app (from its public JWKS). */
  let appKeys: string[] = [];
  try {
    const res = await fetchImpl(`${issuer}/.well-known/jwks.json`, {
      signal: AbortSignal.timeout(10_000),
    });
    const date = res.headers.get("date");
    if (date) {
      const skew = Math.round((Date.now() - Date.parse(date)) / 1000);
      const ok = Math.abs(skew) <= 5;
      checks.push({
        ok,
        label: `This computer's clock is within 5 s of Clerk's (off by ${skew} s)`,
        ...(ok
          ? {}
          : {
              fix: 'Windows: Settings → Time & language → Date & time → "Set time automatically" on, then "Sync now".',
            }),
      });
    }
    const jwks = (await res.json()) as { keys?: JwkKey[] };
    const keys = (jwks.keys ?? []).map((k) => k.n).filter(Boolean);
    appKeys = keys as string[];
    const line = jwks.keys?.[0] ? envLineFor(jwks.keys[0]) : null;
    if (!mine && line) {
      checks.push({
        ok: false,
        label: "CLERK_JWT_KEY can be filled in from your Clerk app",
        fix: `Put this line in the root .env (it's a public key, safe to copy), replacing the CLERK_JWT_KEY line:\n${line}`,
      });
    }
    if (mine) {
      const ok = keys.includes(mine);
      checks.push({
        ok,
        label: "CLERK_JWT_KEY is the signing key of that Clerk app",
        ...(ok
          ? {}
          : {
              fix: "CLERK_JWT_KEY is from another Clerk app. Copy the PEM public key from the same app as the publishable key (Clerk → API keys).",
            }),
      });
    }
  } catch {
    checks.push({
      ok: false,
      label: `Reached ${issuer}`,
      fix: "Couldn't reach Clerk: check the internet connection, then run this again.",
    });
  }

  if (env.CLERK_SECRET_KEY && !placeholder(env.CLERK_SECRET_KEY)) {
    try {
      const res = await fetchImpl("https://api.clerk.com/v1/jwks", {
        headers: { authorization: `Bearer ${env.CLERK_SECRET_KEY}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 401 || res.status === 403) {
        checks.push({
          ok: false,
          label: "CLERK_SECRET_KEY is accepted by Clerk",
          fix: "Copy CLERK_SECRET_KEY again from Clerk → API keys.",
        });
      } else {
        const jwks = (await res.json()) as { keys?: { n?: string }[] };
        // Same app = the secret key's signing keys are the publishable key's app's keys.
        const secretKeys = (jwks.keys ?? []).map((k) => k.n);
        const ok = secretKeys.some((n) => n !== undefined && appKeys.includes(n));
        checks.push({
          ok,
          label: "CLERK_SECRET_KEY belongs to the same Clerk app",
          ...(ok
            ? {}
            : { fix: "Copy CLERK_SECRET_KEY from the same Clerk app as the other keys." }),
        });
      }
    } catch {
      checks.push({
        ok: false,
        label: "Reached Clerk's API",
        fix: "Couldn't reach api.clerk.com: check the internet connection, then run this again.",
      });
    }
  }
  return checks;
}

async function main() {
  const { checks, issuer } = localChecks(process.env);
  if (issuer) checks.push(...(await remoteChecks(process.env, issuer)));
  let failed = 0;
  for (const c of checks) {
    if (!c.ok) failed += 1;
    console.log(`${c.ok ? "✓" : "✗"} ${c.label}`);
    if (!c.ok && c.fix) console.log(`    → ${c.fix.replace(/\n/g, "\n      ")}`);
  }
  console.log(
    failed
      ? `\n${failed} problem${failed === 1 ? "" : "s"} found. Fix them in the root .env, restart pnpm dev, sign out and sign in again.`
      : "\nThe sign-in settings look right. If you're still refused, send the API terminal's \"Session token rejected\" line.",
  );
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("check-auth.ts")) void main();
