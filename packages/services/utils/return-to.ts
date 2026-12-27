/**
 * Where people may be sent after connecting an app (SECURITY §2 "Connect redirect",
 * ARCHITECTURE §17.4). Only pages inside the web app (`WEB_URL` origin, under /app)
 * and the future mobile app's scheme. The result is stored server-side on the pending
 * connection and never echoed from a query string.
 */
import { env } from "../env";
import { ValidationError } from "./errors";

export type ReturnToOptions = { webUrl?: string; mobileScheme?: string | undefined };

export function defaultReturnTo(webUrl: string = env.WEB_URL): string {
  return `${new URL(webUrl).origin}/app/integrations`;
}

/** Normalises an allowed `returnTo` to an absolute URL, or throws ValidationError. */
export function resolveReturnTo(value: string | undefined, options: ReturnToOptions = {}): string {
  const webUrl = options.webUrl ?? env.WEB_URL;
  const mobileScheme =
    "mobileScheme" in options ? options.mobileScheme : env.MOBILE_DEEP_LINK_SCHEME;
  if (value === undefined || value === "") return defaultReturnTo(webUrl);

  const refuse = () =>
    new ValidationError("returnTo not allowed", "That return address isn't allowed.");
  // Backslashes and control characters let some browsers read "/\evil.com" as another host.
  if (value.length > 2048 || /[\\\u0000-\u001f\u007f]/.test(value)) throw refuse();

  const web = new URL(webUrl);
  if (value.startsWith("/")) {
    if (value.startsWith("//")) throw refuse();
    const url = new URL(value, web.origin);
    if (url.origin !== web.origin || !isAppPath(url.pathname)) throw refuse();
    return url.toString();
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw refuse();
  }
  if (url.origin === web.origin && isAppPath(url.pathname) && !url.username && !url.password) {
    return url.toString();
  }
  if (mobileScheme && url.protocol === `${mobileScheme}:`) return url.toString();
  throw refuse();
}

function isAppPath(pathname: string): boolean {
  return pathname === "/app" || pathname.startsWith("/app/");
}
