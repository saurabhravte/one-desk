/**
 * One instance of every service, wired together here (the only place services meet).
 * Routers and apps/api import from this file.
 */
import AuthService from "@repo/services/auth";
import DashboardService from "@repo/services/dashboard";
import HistoryService from "@repo/services/history";
import UserService from "@repo/services/user";
import WebhooksService from "@repo/services/webhooks";

export const historyService = new HistoryService();
export const userService = new UserService();
export const authService = new AuthService(historyService);
export const dashboardService = new DashboardService();
export const webhooksService = new WebhooksService(userService, historyService);
