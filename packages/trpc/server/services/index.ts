/**
 * One instance of every service, wired together here (the only place services meet).
 * Routers and apps/api import from this file.
 */
import AiService from "@repo/services/ai";
import { AppClient } from "@repo/services/apps/shared";
import DocsService from "@repo/services/docs";
import DriveService from "@repo/services/drive";
import GithubService from "@repo/services/github";
import JiraService from "@repo/services/jira";
import MeetService from "@repo/services/meet";
import SheetsService from "@repo/services/sheets";
import SlackService from "@repo/services/slack";
import AgentService from "@repo/services/ai/agent";
import PriorityService from "@repo/services/ai/priority";
import AuthService from "@repo/services/auth";
import CalendarService from "@repo/services/calendar";
import DashboardService from "@repo/services/dashboard";
import HistoryService from "@repo/services/history";
import GmailService from "@repo/services/gmail";
import ComposeService from "@repo/services/gmail/compose";
import IntegrationsService from "@repo/services/integrations";
import UserService from "@repo/services/user";
import WebhooksService from "@repo/services/webhooks";
import BillingService from "@repo/services/billing";
import FeatureRequestsService from "@repo/services/feature-requests";
import HistoryUndoService from "@repo/services/history/undo";
import SettingsService from "@repo/services/settings";
import EmbeddingsService from "@repo/services/search/embeddings";
import SearchService from "@repo/services/search";
import SyncService from "@repo/services/sync";

export const historyService = new HistoryService();
export const userService = new UserService();
export const authService = new AuthService(historyService);
export const dashboardService = new DashboardService();
export const integrationsService = new IntegrationsService(historyService);
export const gmailService = new GmailService(historyService, integrationsService);
export const composeService = new ComposeService(historyService, gmailService);
export const calendarService = new CalendarService(historyService, integrationsService);
export const aiService = new AiService(historyService);
export const priorityService = new PriorityService(aiService, historyService);

// Phase 6 apps: one shared client (connection checks, errors, History), one service each.
const appClient = new AppClient(integrationsService, historyService);
export const driveService = new DriveService(appClient);
export const sheetsService = new SheetsService(appClient);
export const docsService = new DocsService(appClient);
export const meetService = new MeetService(appClient);
export const slackService = new SlackService(appClient);
export const githubService = new GithubService(appClient);
export const jiraService = new JiraService(appClient);

export const agentService = new AgentService(
  aiService,
  historyService,
  gmailService,
  composeService,
  calendarService,
  {
    apps: {
      client: appClient,
      drive: driveService,
      sheets: sheetsService,
      docs: docsService,
      meet: meetService,
      slack: slackService,
      github: githubService,
      jira: jiraService,
    },
  },
);
// Phase 7: settings, History's Undo, feature requests and billing.
export const settingsService = new SettingsService(historyService);
export const historyUndoService = new HistoryUndoService(
  gmailService,
  calendarService,
  settingsService,
);
export const featureRequestsService = new FeatureRequestsService(historyService);
export const billingService = new BillingService(historyService);
// Phase 8: push → sync → live updates, embeddings and search.
export const syncService = new SyncService(gmailService, calendarService);
export const embeddingsService = new EmbeddingsService(aiService);
export const searchService = new SearchService(embeddingsService);
export const webhooksService = new WebhooksService(
  userService,
  historyService,
  billingService,
  syncService,
);
