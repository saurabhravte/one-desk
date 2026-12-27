import express, { Router, type RequestHandler } from "express";
import { getCorsair } from "@repo/services/clients/corsair";
import { notFound } from "./middleware/errors";

/**
 * Corsair Hub delivery (T2.2, ARCHITECTURE §5, MEMORY D6): the Hub POSTs signed
 * results (finished connects, relayed webhooks) to the mount path itself.
 *
 * - Mounted BEFORE express.json(): Corsair checks the Hub's HMAC over the exact
 *   bytes, so the body stays raw (express.raw → req.rawBody).
 * - Only `POST /` is served. Corsair's management routes (tenants, connection
 *   status, connect links, /call) have no auth, so every other path is a 404 and
 *   management happens in-process through IntegrationsService.
 * - 503 when this server has no Corsair keys.
 */
export function corsairDeliveryRouter(): Router {
  const router = Router();
  let handler: RequestHandler | undefined;

  router.post("/", express.raw({ type: "*/*", limit: "1mb" }), (req, res, next) => {
    const corsair = getCorsair();
    if (!corsair) {
      res.status(503).json({
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Connecting apps isn't set up on this server.",
        },
      });
      return;
    }
    (req as typeof req & { rawBody?: Buffer }).rawBody = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.alloc(0);
    handler ??= corsair.deliveryHandler() as unknown as RequestHandler;
    return handler(req, res, next);
  });

  router.use(notFound);
  return router;
}
