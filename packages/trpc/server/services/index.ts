/**
 * One instance of every service, wired together here (the only place services meet).
 * Routers and apps/api import from this file.
 */
import AiService from "@repo/services/ai";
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
export const agentService = new AgentService(
  aiService,
  historyService,
  gmailService,
  composeService,
  calendarService,
);
export const webhooksService = new WebhooksService(userService, historyService);