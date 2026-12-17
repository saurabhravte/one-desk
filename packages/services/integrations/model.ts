import { z } from "zod";

/** Mirrors the `provider` DB enum. */
export const providers = [
  "gmail",
  "google_calendar",
  "google_meet",
  "google_drive",
  "google_sheets",
  "google_docs",
  "slack",
  "github",
  "jira",
] as const;
export const providerSchema = z.enum(providers);
export type Provider = z.infer<typeof providerSchema>;

/** Apps people can connect today (Phase 2). The rest show as "Coming soon". */
export const connectableProviders = ["gmail", "google_calendar"] as const;
export const connectableProviderSchema = z.enum(connectableProviders);
export type ConnectableProvider = z.infer<typeof connectableProviderSchema>;

/** Mirrors the `integration_status` DB enum. */
export const integrationStatuses = [
  "not_connected",
  "connecting",
  "connected",
  "needs_reconnect",
  "error",
  "disconnected",
] as const;
export const integrationStatusSchema = z.enum(integrationStatuses);
export type IntegrationStatus = z.infer<typeof integrationStatusSchema>;

/** Display names (also used in history lines and errors). */
export const PROVIDER_NAMES: Record<Provider, string> = {
  gmail: "Gmail",
  google_calendar: "Google Calendar",
  google_meet: "Google Meet",
  google_drive: "Google Drive",
  google_sheets: "Google Sheets",
  google_docs: "Google Docs",
  slack: "Slack",
  github: "GitHub",
  jira: "Jira",
};

export const integrationSchema = z.object({
  provider: providerSchema,
  name: z.string(),
  /** False for apps that are planned but can't be connected yet. */
  available: z.boolean(),
  status: integrationStatusSchema,
  /** The connected address, when the app tells us (Gmail). */
  accountEmail: z.string().nullable(),
  connectedAt: z.iso.datetime().nullable(),
  /** Plain words for needs_reconnect / error. */
  errorMessage: z.string().nullable(),
});
export type Integration = z.infer<typeof integrationSchema>;

export const integrationsOverviewSchema = z.object({
  /** False when this server has no Corsair keys: nothing can be connected. */
  configured: z.boolean(),
  apps: z.array(integrationSchema),
});
export type IntegrationsOverview = z.infer<typeof integrationsOverviewSchema>;

export const createConnectLinkInputSchema = z.object({
  provider: connectableProviderSchema,
  /** Where to land afterwards: a path under /app, or the mobile deep-link scheme. */
  returnTo: z.string().max(2048).optional(),
});
export type CreateConnectLinkInput = z.infer<typeof createConnectLinkInputSchema>;

export const connectLinkSchema = z.object({ connectUrl: z.url() });

export const finishConnectSchema = z.object({
  /** Absolute, allowlisted address to continue to. */
  returnTo: z.string(),
  provider: connectableProviderSchema.nullable(),
  status: integrationStatusSchema.nullable(),
});
export type FinishConnect = z.infer<typeof finishConnectSchema>;

export const disconnectInputSchema = z.object({ provider: connectableProviderSchema });