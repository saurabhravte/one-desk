/**
 * Log redaction (SECURITY §4). Never log tokens, keys, passwords, email bodies or AI
 * key plaintext. Applied to every log line by @repo/logger, and reused for
 * history_log metadata.
 */
export const REDACTED = "[REDACTED]";

/** Keys redacted at any depth (compared lower-case with "-" and "_" removed). */
const SENSITIVE_KEYS = new Set([
  "authorization",
  "cookie",
  "setcookie",
  "password",
  "secret",
  "apikey",
  "xapikey",
  "ciphertext",
  "plaintext",
  "bodytext",
  "body",
  "html",
  "content",
  "connectionparams",
  "svixsignature",
  "xrazorpaysignature",
  "dek",
  "kek",
]);

const SENSITIVE_SUFFIXES = ["token", "secret", "password", "apikey", "privatekey", "signature"];

/** Secret-looking values inside strings. */
const SECRET_PATTERNS: ReadonlyArray<RegExp> = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, // JWT
  /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{8,}/g, // Clerk / Stripe-style
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}/g, // OpenAI / Anthropic
  /\bAIza[0-9A-Za-z_-]{20,}/g, // Google API keys
  /\bck_(?:dev|prod)_[A-Za-z0-9_-]{8,}/g, // Corsair Hub
  /\bwhsec_[A-Za-z0-9+/=]{8,}/g, // Svix
  /\brzp_(?:live|test)_[A-Za-z0-9]{8,}/g, // Razorpay
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /(postgres(?:ql)?:\/\/[^:\s/]+:)[^@\s]+@/g, // password in a connection string
];

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_]/g, "");
  return (
    SENSITIVE_KEYS.has(normalized) ||
    SENSITIVE_SUFFIXES.some((suffix) => normalized.endsWith(suffix))
  );
}

export function redactString(value: string): string {
  let out = value;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, (match, prefix?: string) =>
      // keep the "postgres://user:" part of a connection string
      typeof prefix === "string" && match.startsWith(prefix) ? `${prefix}${REDACTED}@` : REDACTED,
    );
  }
  return out;
}

const MAX_DEPTH = 8;

/** Deep copy with sensitive keys and secret-looking strings replaced. */
export function redact<T>(value: T): T {
  return walk(value, 0, new WeakSet()) as T;
}

function walk(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (typeof value === "string") return redactString(value);
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return "[Circular]";
  if (depth >= MAX_DEPTH) return "[Truncated]";
  seen.add(value);

  if (value instanceof Error) {
    const out: Record<string, unknown> = {
      name: value.name,
      message: redactString(value.message),
    };
    if (value.stack) out.stack = redactString(value.stack);
    for (const [k, v] of Object.entries(value)) {
      out[k] = isSensitiveKey(k) ? REDACTED : walk(v, depth + 1, seen);
    }
    return out;
  }
  if (value instanceof Date) return value;
  if (Buffer.isBuffer(value)) return `[Buffer ${value.length} bytes]`;
  if (Array.isArray(value)) return value.map((item) => walk(item, depth + 1, seen));

  const out: Record<string | symbol, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = isSensitiveKey(k) ? REDACTED : walk(v, depth + 1, seen);
  }
  // Keep winston's symbol keys (level, message, splat) untouched.
  for (const symbol of Object.getOwnPropertySymbols(value)) {
    out[symbol] = (value as Record<symbol, unknown>)[symbol];
  }
  return out;
}
