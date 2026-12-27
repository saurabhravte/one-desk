import express, { type RequestHandler, type Router } from "express";
import { MAIL_UPLOAD_MAX_BYTES } from "@repo/database/schema";
import { logger } from "@repo/logger";
import type ComposeService from "@repo/services/gmail/compose";
import { AppError } from "@repo/services/utils/errors";
import { createUserRateLimiter, type RateLimitConfig } from "@repo/services/utils/rate-limit";
import { bearerToken, createContextFromToken } from "@repo/trpc/server";

/** Where the compose form uploads attachments (D85). */
export const UPLOADS_PATH = "/uploads/attachments";

const STATUS: Record<string, number> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  PRECONDITION_FAILED: 412,
  TOO_MANY_REQUESTS: 429,
};

function fail(res: express.Response, status: number, code: string, message: string) {
  res.status(status).json({ error: { code, message } });
}

/**
 * POST /uploads/attachments — one file per request, raw bytes in the body (not JSON,
 * not multipart), so the 1 MB JSON limit elsewhere stays as it is.
 *
 * - Authorization: Bearer <Clerk session token>, verified like every tRPC call; the
 *   owner is the signed-in person, never something the request says.
 * - X-File-Name: the name, encodeURIComponent'd. Content-Type: the file's type.
 * - At most 10 MB (express.raw refuses more with 413 before reading it all), and the
 *   per-person "send" rate limit.
 * Answers 201 { id, filename, mimeType, size }. Never logs names or contents.
 */
export function uploadsRouter(options: {
  compose: ComposeService;
  rateLimits: RateLimitConfig;
}): Router {
  const router = express.Router();
  const limiter = createUserRateLimiter("send", options.rateLimits);

  const handle: RequestHandler = async (req, res) => {
    let userId: string;
    try {
      ({ userId } = await createContextFromToken(
        bearerToken(req.headers.authorization),
        req.id,
      ).getAuth());
    } catch {
      fail(res, 401, "UNAUTHORIZED", "Sign in again to add attachments.");
      return;
    }

    let filename: string;
    try {
      filename = decodeURIComponent(String(req.headers["x-file-name"] ?? ""));
    } catch {
      fail(res, 400, "BAD_REQUEST", "That file name isn't valid.");
      return;
    }
    const data: unknown = req.body;
    if (!Buffer.isBuffer(data)) {
      fail(res, 400, "BAD_REQUEST", "That file is empty.");
      return;
    }

    try {
      await limiter.consume(userId);
      const upload = await options.compose.saveUpload(userId, {
        filename,
        mimeType: String(req.headers["content-type"] ?? "application/octet-stream"),
        data,
      });
      res.status(201).json(upload);
    } catch (error) {
      if (error instanceof AppError) {
        fail(res, STATUS[error.code] ?? 400, error.code, error.userMessage);
        return;
      }
      logger.error("Attachment upload failed", { requestId: req.id, error: String(error) });
      fail(res, 500, "INTERNAL_SERVER_ERROR", "We couldn't add that file. Try again.");
    }
  };

  router.post(
    "/",
    // Every content type is read as bytes; anything over the limit is refused unread.
    express.raw({ type: () => true, limit: MAIL_UPLOAD_MAX_BYTES }),
    handle,
  );
  return router;
}
