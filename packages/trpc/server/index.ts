import { router } from "./trpc";

import { healthRouter } from "./routes/health/route";
import { authRouter } from "./routes/auth/route";
import { userRouter } from "./routes/user/route";
import { dashboardRouter } from "./routes/dashboard/route";
import { gmailRouter } from "./routes/gmail/route";
import { calendarRouter } from "./routes/calendar/route";
import { integrationsRouter } from "./routes/integrations/route";
import { aiRouter } from "./routes/ai/route";

export const serverRouter = router({
  health: healthRouter,
  auth: authRouter,
  user: userRouter,
  dashboard: dashboardRouter,
  integrations: integrationsRouter,
  gmail: gmailRouter,
  calendar: calendarRouter,
  ai: aiRouter,
});

export { createContext, createContextFromToken, bearerToken } from "./context";
export type { AuthContext, Context } from "./context";
export type ServerRouter = typeof serverRouter;