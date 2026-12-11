/**
 * Where to go after signing in. `redirect_url` comes from the address bar, so it is
 * untrusted: only paths on our own origin are allowed (no open redirects), and the
 * auth pages themselves are never a destination.
 */
export const DEFAULT_AFTER_AUTH = "/app";

const AUTH_PATHS = ["/sign-in", "/sign-up"];

export function safeRedirect(value: string | null | undefined, origin: string): string {
  if (!value) return DEFAULT_AFTER_AUTH;
  // Backslashes and control characters are normalised differently by browsers.
  if (
    value.includes("\\") ||
    [...value].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)
  ) {
    return DEFAULT_AFTER_AUTH;
  }
  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    return DEFAULT_AFTER_AUTH;
  }
  if (url.origin !== new URL(origin).origin) return DEFAULT_AFTER_AUTH;
  if (url.protocol !== "http:" && url.protocol !== "https:") return DEFAULT_AFTER_AUTH;
  if (AUTH_PATHS.some((p) => url.pathname === p || url.pathname.startsWith(`${p}/`)))
    return DEFAULT_AFTER_AUTH;
  return `${url.pathname}${url.search}${url.hash}`;
}
