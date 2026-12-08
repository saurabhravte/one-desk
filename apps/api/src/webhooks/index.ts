import express, { Router } from "express";
import { webhooksService } from "@repo/trpc/server/services";

/**
 * Webhook HTTP endpoints. Mounted BEFORE express.json(): signatures are checked
 * against the raw body. All logic lives in WebhooksService.
 *   POST /webhooks/clerk     (Svix-signed; T1.26)
 *   POST /webhooks/razorpay  (T7.5b)
 */
export function webhooksRouter(): Router {
  const router = Router();

  router.post("/clerk", express.raw({ type: "*/*", limit: "1mb" }), async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    const outcome = await webhooksService.handleClerk(raw, {
      "svix-id": req.get("svix-id"),
      "svix-timestamp": req.get("svix-timestamp"),
      "svix-signature": req.get("svix-signature"),
    });
    if (outcome.status === "rejected") {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Invalid signature." } });
      return;
    }
    // Duplicates and ignored event types are still a success for the sender.
    res.status(200).json({ ok: true, status: outcome.status });
  });

  return router;
}
