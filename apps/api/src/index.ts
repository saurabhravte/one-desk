import http from "node:http";
import { logger } from "@repo/logger";
import { closeDatabase } from "@repo/database";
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

    // Stop accepting, let in-flight requests finish, then close the DB pools.
    // (pg-boss stops here too once jobs exist.)
    server.close(() => {
      closeDatabase()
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
