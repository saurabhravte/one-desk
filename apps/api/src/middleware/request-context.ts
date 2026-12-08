import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { logger } from "@repo/logger";

const VALID_REQUEST_ID = /^[A-Za-z0-9._-]{8,128}$/;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Express's augmentation point
  namespace Express {
    interface Request {
      /** Correlation id: echoed in the x-request-id response header and every log line. */
      id: string;
    }
  }
}

/** Accepts a well-formed incoming x-request-id (from a proxy), otherwise makes one. */
export function requestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.get("x-request-id");
  req.id = incoming && VALID_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader("x-request-id", req.id);
  next();
}

/**
 * One line per request: method, path WITHOUT the query string (the SSE link may carry
 * a token there), status and duration. Never headers or bodies.
 */
export function accessLog(req: Request, res: Response, next: NextFunction): void {
  const started = process.hrtime.bigint();
  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
    logger.info("http", {
      requestId: req.id,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Math.round(durationMs),
    });
  });
  next();
}
