import { router } from "./trpc";

import { healthRouter } from "./routes/health/route";
import { authRouter } from "./routes/auth/route";
import { userRouter } from "./routes/user/route";
import { dashboardRouter } from "./routes/dashboard/route";
import { gmailRouter } from "./routes/gmail/route";
import { calendarRouter } from "./routes/calendar/route";
import { integrationsRouter } from "./routes/integrations/route";
import { aiRouter } from "./routes/ai/route";
import { billingRouter } from "./routes/billing/route";
import { realtimeRouter } from "./routes/realtime/route";
import { searchRouter } from "./routes/search/route";
import { featureRequestsRouter } from "./routes/feature-requests/route";
import { historyRouter } from "./routes/history/route";
import { settingsRouter } from "./routes/settings/route";
import {
  docsRouter,
  driveRouter,
  githubRouter,
  jiraRouter,
  meetRouter,
  sheetsRouter,
  slackRouter,
} from "./routes/apps/route";

export const serverRouter = router({
  health: healthRouter,
  auth: authRouter,
  user: userRouter,
  dashboard: dashboardRouter,
  integrations: integrationsRouter,
  gmail: gmailRouter,
  calendar: calendarRouter,
  ai: aiRouter,
  drive: driveRouter,
  sheets: sheetsRouter,
  docs: docsRouter,
  meet: meetRouter,
  slack: slackRouter,
  github: githubRouter,
  jira: jiraRouter,
  history: historyRouter,
  settings: settingsRouter,
  featureRequests: featureRequestsRouter,
  billing: billingRouter,
  realtime: realtimeRouter,
  search: searchRouter,
});

export { createContext, createContextFromToken, bearerToken } from "./context";
export type { AuthContext, Context } from "./context";
export type ServerRouter = typeof serverRouter;
