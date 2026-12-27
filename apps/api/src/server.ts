import express, { type RequestHandler } from "express";
import * as trpcExpress from "@trpc/server/adapters/express";
import { generateOpenApiDocument, createOpenApiExpressMiddleware } from "trpc-to-openapi";
import { apiReference } from "@scalar/express-api-reference";
import { logger } from "@repo/logger";
import { serverRouter, createContext } from "@repo/trpc/server";
import { composeService } from "@repo/trpc/server/services";
import type ComposeService from "@repo/services/gmail/compose";
import { parseRateLimitConfig, type RateLimitConfig } from "@repo/services/utils/rate-limit";
import { env as defaultEnv, type ApiEnv } from "./env";
import { accessLog, requestId } from "./middleware/request-context";
import { apiCors, apiHelmet, docsHelmet } from "./middleware/security";
import { ipRateLimit } from "./middleware/rate-limit";
import { errorHandler, notFound } from "./middleware/errors";
import { requireAdmin } from "./middleware/admin";
import { webhooksRouter } from "./webhooks";
import { corsairDeliveryRouter } from "./corsair";
import { CORSAIR_DELIVERY_PATH } from "@repo/services/clients/corsair";
import { UPLOADS_PATH, uploadsRouter } from "./uploads";

export type AppOptions = {
  env: ApiEnv;
  rateLimits: RateLimitConfig;
  /**
   * Who may open /docs and /openapi.json when SCALAR_DOCS_ENABLED is on. In production
   * this must be an admin check (SECURITY §6); without one, production docs stay closed.
   */
  docsAccess?: RequestHandler;
  /** Tests may pass their own; defaults to the app's ComposeService. */
  compose?: ComposeService;
};

const denyDocs: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "Not found." } });
};

export function createApp(options: AppOptions): express.Express {
  const { env, rateLimits } = options;
  const production = env.NODE_ENV === "production";
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY);
  app.use(requestId);
  app.use(accessLog);

  // Webhooks and Corsair delivery mount here, BEFORE express.json(): signature checks
  // need the raw body (T1.26, T2.2, T7.5b). No CORS on these routes.
  app.use("/webhooks", apiHelmet(production), ipRateLimit("webhook", rateLimits), webhooksRouter());
  // Corsair Hub delivery: must come before the "/api" mount below (same prefix).
  app.use(
    CORSAIR_DELIVERY_PATH,
    apiHelmet(production),
    ipRateLimit("webhook", rateLimits),
    corsairDeliveryRouter(),
  );

  app.get("/", apiHelmet(production), (_req, res) => {
    res.json({ message: "OneDesk API is up and running" });
  });
  app.get("/health", apiHelmet(production), (_req, res) => {
    res.json({ message: "OneDesk API is healthy", healthy: true });
  });

  // API docs: on by default in development, off in production; admin-only when on there.
  if (env.SCALAR_DOCS_ENABLED) {
    const access = options.docsAccess ?? (production ? denyDocs : undefined);
    const guard: RequestHandler[] = access ? [access] : [];
    const openApiDocument = generateOpenApiDocument(serverRouter, {
      title: "OneDesk API",
      version: "1.0.0",
      baseUrl: env.BASE_URL.concat("/api"),
    });
    app.get("/openapi.json", apiHelmet(production), ...guard, (_req, res) => {
      res.json(openApiDocument);
    });
    // Behind a guard the page cannot fetch /openapi.json without the token, so the
    // document is embedded in the page itself.
    const reference = access
      ? apiReference({ content: openApiDocument })
      : apiReference({ url: "/openapi.json" });
    app.use("/docs", docsHelmet(production), ...guard, reference);
    logger.debug(`API docs: ${env.BASE_URL}/docs`);
  }

  // Attachments (D85): raw bytes up to 10 MB, its own body parser, before the JSON one.
  app.use(
    UPLOADS_PATH,
    apiHelmet(production),
    apiCors(env.WEB_URL, ["x-file-name"]),
    ipRateLimit("ip", rateLimits),
    uploadsRouter({ compose: options.compose ?? composeService, rateLimits }),
  );

  // Browser-facing API: CORS (WEB_URL only), per-IP safety net, JSON up to 1 MB.
  const browserApi = [
    apiHelmet(production),
    apiCors(env.WEB_URL),
    ipRateLimit("ip", rateLimits),
    express.json({ limit: "1mb" }),
  ];

  app.use(
    "/api",
    ...browserApi,
    createOpenApiExpressMiddleware({ router: serverRouter, createContext }),
  );
  app.use(
    "/trpc",
    ...browserApi,
    trpcExpress.createExpressMiddleware({ router: serverRouter, createContext }),
  );

  app.use(apiHelmet(production), notFound);
  app.use(errorHandler);
  return app;
}

export const app = createApp({
  env: defaultEnv,
  rateLimits: parseRateLimitConfig(process.env),
  // In production the docs (when enabled) are for admins only.
  ...(defaultEnv.NODE_ENV === "production" ? { docsAccess: requireAdmin } : {}),
});

export default app;
