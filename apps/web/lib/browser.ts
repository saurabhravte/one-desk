/**
 * Full-page navigation to another site or app (Corsair's Hub, a mobile deep link).
 * In one place so tests can replace it; in-app navigation uses the router.
 */
export function openUrl(url: string): void {
  window.location.assign(url);
}

export function replaceUrl(url: string): void {
  window.location.replace(url);
}
