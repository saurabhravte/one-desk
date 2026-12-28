// @ts-check
/**
 * HTTP security headers for every web page (SECURITY §6, T9.8). Plain JS so
 * next.config.js can import it without a build step.
 *
 * The CSP allows only what the pages load: our own files, the API, Clerk (its Frontend
 * API host comes from the publishable key, plus its avatar images, its bot check and
 * Clerk Protect, its fraud check on sign-up, at *.protect.clerk.com) and
 * Razorpay Checkout. Next.js adds small inline scripts to every page, so scripts need
 * 'unsafe-inline' (a nonce would make every page dynamic); 'unsafe-eval' only in
 * development, for React's error overlay.
 */

/** Clerk Protect's hosts (clerk.com/docs/guides/secure/best-practices/csp-headers). */
const CLERK_PROTECT = "https://*.protect.clerk.com";

/**
 * Clerk's Frontend API host, from the publishable key (pk_test_<base64 host + "$">).
 * @param {string | undefined} publishableKey
 * @returns {string | null}
 */
export function clerkFrontendHost(publishableKey) {
  const encoded = (publishableKey ?? "").replace(/^pk_(test|live)_/, "");
  if (!encoded || encoded === publishableKey) return null;
  try {
    const host = atob(encoded).replace(/\$$/, "");
    return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) ? host : null;
  } catch {
    return null;
  }
}

/**
 * The API's origin when it lives elsewhere (NEXT_PUBLIC_API_URL), else null.
 * @param {string | undefined} apiUrl
 * @returns {string | null}
 */
export function apiOrigin(apiUrl) {
  if (!apiUrl) return null;
  try {
    return new URL(apiUrl).origin;
  } catch {
    return null;
  }
}

/**
 * @param {{ publishableKey?: string | undefined; apiUrl?: string | undefined; production: boolean }} options
 * @returns {{ key: string; value: string }[]}
 */
export function securityHeaders({ publishableKey, apiUrl, production }) {
  const clerkHost = clerkFrontendHost(publishableKey);
  const clerk = clerkHost ? `https://${clerkHost}` : "https://*.clerk.accounts.dev";
  const api = apiOrigin(apiUrl);
  const csp = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      "'unsafe-inline'",
      ...(production ? [] : ["'unsafe-eval'"]),
      clerk,
      CLERK_PROTECT,
      "https://challenges.cloudflare.com",
      "https://checkout.razorpay.com",
    ],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https://img.clerk.com"],
    "font-src": ["'self'"],
    "connect-src": [
      "'self'",
      ...(api ? [api] : []),
      clerk,
      // Protect's hosts answer on ports other than 443, so the port wildcard is needed.
      `${CLERK_PROTECT}:*`,
      "https://clerk-telemetry.com",
      "https://api.razorpay.com",
      "https://lumberjack.razorpay.com",
      ...(production ? [] : ["ws:", "wss:"]),
    ],
    "frame-src": [
      "https://challenges.cloudflare.com",
      CLERK_PROTECT,
      "https://api.razorpay.com",
      "https://checkout.razorpay.com",
    ],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    ...(production ? { "upgrade-insecure-requests": [] } : {}),
  };
  const policy = Object.entries(csp)
    .map(([name, values]) => [name, ...values].join(" "))
    .join("; ");

  return [
    { key: "Content-Security-Policy", value: policy },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(self), usb=(), interest-cohort=()",
    },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
    ...(production
      ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
      : []),
  ];
}
