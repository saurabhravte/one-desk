import type { ErrorRequestHandler, RequestHandler } from "express";
import { logger } from "@repo/logger";

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "Not found." } });
};

/** Last handler: generic JSON errors, never stack traces or upstream messages. */
export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const status =
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number"
      ? error.status
      : 500;
  if (status === 413) {
    res
      .status(413)
      .json({ error: { code: "PAYLOAD_TOO_LARGE", message: "That request is too large." } });
    return;
  }
  if (status >= 400 && status < 500) {
    res
      .status(status)
      .json({ error: { code: "BAD_REQUEST", message: "That request isn't valid." } });
    return;
  }
  logger.error("Unhandled request error", { requestId: req.id, err: error });
  res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "Something went wrong on our side.",
      requestId: req.id,
    },
  });
};
