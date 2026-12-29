import cors from "cors";
import helmet from "helmet";
import type { RequestHandler } from "express";

/** JSON API: nothing may load or frame it (SECURITY §6). */
export function apiHelmet(production: boolean): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    },
    crossOriginResourcePolicy: { policy: "same-site" },
    referrerPolicy: { policy: "no-referrer" },
    strictTransportSecurity: production ? { maxAge: 31_536_000, includeSubDomains: true } : false,
  });
}

/** Relaxed CSP only for the Scalar docs page (loads its UI from jsDelivr). */
export function docsHelmet(production: boolean): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net"],
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          "https://cdn.jsdelivr.net",
          "https://fonts.scalar.com",
        ],
        fontSrc: ["'self'", "data:", "https://fonts.scalar.com", "https://cdn.jsdelivr.net"],
        imgSrc: ["'self'", "data:", "blob:", "https:"],
        connectSrc: ["'self'", "https://cdn.jsdelivr.net", "https://proxy.scalar.com"],
        workerSrc: ["'self'", "blob:"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: "same-site" },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: "no-referrer" },
    strictTransportSecurity: production ? { maxAge: 31_536_000, includeSubDomains: true } : false,
  });
}

/**
 * Browser clients only from WEB_URL. Bearer tokens, never cookies, so credentials
 * stay off on both sides (D15). Not used on webhook or Corsair delivery routes.
 */
export function apiCors(webUrl: string, extraHeaders: string[] = []): RequestHandler {
  const allowed = new URL(webUrl).origin;
  return cors({
    // Reflect the origin only when it is exactly WEB_URL's; others get no CORS headers.
    origin: (origin, callback) => callback(null, origin === allowed),
    credentials: false,
    // trpc-accept: the streaming link (the assistant's word-by-word replies) sends it.
    allowedHeaders: [
      "authorization",
      "content-type",
      "trpc-accept",
      "x-trpc-source",
      ...extraHeaders,
    ],
    methods: ["GET", "POST", "OPTIONS"],
    maxAge: 600,
  });
}
