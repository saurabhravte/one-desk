import http from "node:http";
import { logger } from "@repo/logger";
import { closeDatabase } from "@repo/database";
import { env as databaseEnv } from "@repo/database/env";
import { purgeExpiredUploads } from "@repo/services/gmail/compose";
import { onAppChange } from "@repo/services/clients/corsair";
import { PostgresHub, publish, setRealtime } from "@repo/services/realtime";
import { enqueueJob } from "@repo/services/utils/jobs";
import {
  calendarService,
  composeService,
  embeddingsService,
  gmailService,
  priorityService,
  syncService,
  webhooksService,
} from "@repo/trpc/server/services";
import type { PgBoss } from "pg-boss";
import { startJobs } from "./jobs";
import { app as expressApplication } from "./server";
import { env } from "./env";

/** How long in-flight requests may take to finish after SIGTERM/SIGINT. */
const SHUTDOWN_GRACE_MS = 10_000;

function init() {
  const server = http.createServer(expressApplication);
  server.on("error", (error: NodeJS.ErrnoException) => {
    logger.error(
      error.code === "EADDRINUSE"
        ? `Port ${env.PORT} is already in use. Stop the other process or set PORT.`
        : "HTTP server error",
      { code: error.code },
    );
    process.exit(1);
  });
  server.listen(env.PORT, () => {
    logger.info(`http server is running on PORT ${env.PORT}`);
  });

  // Live updates across API instances (D12) and push from Gmail / Calendar (T8.1).
  const hub = new PostgresHub();
  setRealtime(hub);
  onAppChange(async (provider, tenantId, data) => {
    await webhooksService.handleCorsairChange(provider, tenantId, data);
  });

  let boss: PgBoss | undefined;
  if (env.JOBS_ENABLED) {
    startJobs({
      connectionString: databaseEnv.DATABASE_SYSTEM_URL,
      handlers: {
        // Imports tell the person's tabs when they finish (no polling, T8.3).
        "gmail-import": async ({ userId }) => {
          const out = await gmailService.importMail(userId);
          await publish(userId, "mail");
          await enqueueJob("embed-new", { userId }, { singletonKey: `embed-new:${userId}` });
          return out;
        },
        "gmail-send": ({ userId, actionId }) => composeService.runScheduledSend(userId, actionId),
        "calendar-import": async ({ userId }) => {
          const out = await calendarService.importCalendar(userId);
          await publish(userId, "calendar");
          await enqueueJob("embed-new", { userId }, { singletonKey: `embed-new:${userId}` });
          return out;
        },
        "classify-mail": ({ userId }) => priorityService.classifyNew(userId),
        "gmail-sync": ({ userId }) => syncService.runGmail(userId),
        "calendar-sync": ({ userId }) => syncService.runCalendar(userId),
        "embed-new": async ({ userId }) => {
          const out = await embeddingsService.embedNew(userId);
          // More waiting: pick up again shortly (a fresh key, as this one is still active).
          if (out.more) {
            await enqueueJob(
              "embed-new",
              { userId },
              { singletonKey: `embed-new:${userId}:next`, startAfterSeconds: 30 },
            );
          }
          return out;
        },
      },
      cleanup: () => purgeExpiredUploads(),
    })
      .then((started) => {
        boss = started;
      })
      .catch((error: unknown) => {
        // The API still serves requests; imports wait until the runner starts, and
        // sends are refused (nothing would run them) until then.
        logger.error("Job runner failed to start", {
          error: error instanceof Error ? error.message : "unknown",
        });
      });
  }

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received: draining requests`);

    const force = setTimeout(() => {
      logger.error("Shutdown took too long; exiting");
      process.exit(1);
    }, SHUTDOWN_GRACE_MS);
    force.unref();

    // Stop accepting, let in-flight requests finish, stop the job runner (running jobs
    // get a few seconds), then close the DB pools.
    server.close(() => {
      (boss ? boss.stop({ graceful: true, timeout: SHUTDOWN_GRACE_MS / 2 }) : Promise.resolve())
        .catch(() => undefined)
        .then(() => hub.close())
        .then(() => closeDatabase())
        .then(() => {
          logger.info("Shutdown complete");
          process.exit(0);
        })
        .catch((error: unknown) => {
          logger.error("Error while closing the database", { err: error });
          process.exit(1);
        });
    });
    server.closeIdleConnections();
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

try {
  init();
} catch (err) {
  logger.error("Error creating http server", { err });
  process.exit(1);
}
