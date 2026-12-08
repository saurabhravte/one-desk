/** @type {import('next').NextConfig} */
const nextConfig = {
  // Next 16.5 writes an AGENTS.md into the app on `next dev` unless disabled.
  // Agent rules for this repo live in RULES.md / CLAUDE.md (one source of truth).
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
