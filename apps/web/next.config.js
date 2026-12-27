import { securityHeaders } from "./lib/security-headers.js";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Next 16.5 writes an AGENTS.md into the app on `next dev` unless disabled.
  // Agent rules for this repo live in RULES.md / CLAUDE.md (one source of truth).
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  poweredByHeader: false,
  // CSP, frame and transport headers on every page (SECURITY §6).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders({
          publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
          apiUrl: process.env.NEXT_PUBLIC_API_URL,
          production: process.env.NODE_ENV === "production",
        }),
      },
    ];
  },
};

export default nextConfig;
