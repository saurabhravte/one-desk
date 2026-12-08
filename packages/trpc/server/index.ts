import { router } from "./trpc";

import { healthRouter } from "./routes/health/route";
import { authRouter } from "./routes/auth/route";
import { userRouter } from "./routes/user/route";
import { dashboardRouter } from "./routes/dashboard/route";

export const serverRouter = router({
  health: healthRouter,
  auth: authRouter,
  user: userRouter,
  dashboard: dashboardRouter,
});

export { createContext, createContextFromToken, bearerToken } from "./context";
export type { AuthContext, Context } from "./context";
export type ServerRouter = typeof serverRouter;
