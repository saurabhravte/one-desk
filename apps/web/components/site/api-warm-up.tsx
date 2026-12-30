"use client";

import { useEffect } from "react";
import { apiAddresses } from "~/lib/network-error";

let started = false;

/**
 * Wakes a sleeping API early. A free-plan API stops after a quiet spell and takes up
 * to a minute to start, so the home and sign-in pages send one anonymous request to
 * its health check: by the time someone has signed in, it is usually awake. Only
 * for an API on another origin (a relative address means the same server). The
 * answer is never read, so `no-cors` keeps the browser from complaining about it.
 */
export function wakeApi(fetchImpl: typeof fetch = fetch): boolean {
  const { health } = apiAddresses();
  if (started || !/^https?:\/\//.test(health)) return false;
  started = true;
  void fetchImpl(health, { mode: "no-cors", cache: "no-store", credentials: "omit" }).catch(
    () => undefined,
  );
  return true;
}

/** Test hook: lets each test start from a page that hasn't woken the API yet. */
export function resetApiWarmUpForTests(): void {
  started = false;
}

export function ApiWarmUp() {
  useEffect(() => {
    wakeApi();
  }, []);
  return null;
}
