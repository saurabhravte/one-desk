import type { RequestHandler } from "express";
import { bearerToken, createContextFromToken } from "@repo/trpc/server";

/**
 * Admin-only gate (used for API docs in production, SECURITY §6). Accepts the Clerk
 * session token as a Bearer header, or `?access_token=` so an admin can open /docs in
 * a browser (the access log never records query strings). Anything else → 404.
 */
export const requireAdmin: RequestHandler = async (req, res, next) => {
  const fromQuery = typeof req.query.access_token === "string" ? req.query.access_token : null;
  const token = bearerToken(req.headers.authorization) ?? fromQuery;
  try {
    const auth = await createContextFromToken(token, req.id).getAuth();
    if (auth.role === "admin") {
      next();
      return;
    }
  } catch {
    // fall through: unauthenticated looks the same as "not here"
  }
  res.status(404).json({ error: { code: "NOT_FOUND", message: "Not found." } });
};
