import { Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { WarningCircle } from "iconoir-react";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { apiAddresses, isNetworkError } from "~/lib/network-error";

/** Shown while a route's loader runs (only after a short delay, so fast pages don't flash). */
export function RoutePending() {
  return (
    <div
      className="text-muted-foreground flex min-h-[50vh] items-center justify-center gap-3"
      aria-live="polite"
    >
      <Spinner />
      Loading…
    </div>
  );
}

/** An /app address that doesn't exist. */
export function RouteNotFound() {
  return (
    <section className="mx-auto flex max-w-md flex-col items-start gap-4 px-6 py-16">
      <title>Page not found · OneDesk</title>
      <h1 className="text-h1">We couldn&apos;t find that page</h1>
      <p className="text-muted-foreground">The link may be old, or the address has a typo.</p>
      <Button asChild size="lg">
        <Link to="/">Go to your desk</Link>
      </Button>
    </section>
  );
}

/**
 * A route failed to load. Plain words, a retry, never internals (DESIGN §11). When
 * the API couldn't be reached at all, say so; in development also say which
 * address was tried, because that is nearly always a setup problem.
 */
export function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const offline = isNetworkError(error);
  // Inlined by Next at build time; not a runtime env var, so not in turbo.json.
  // eslint-disable-next-line turbo/no-undeclared-env-vars
  const dev = process.env.NODE_ENV === "development";
  const { api, health } = apiAddresses();
  return (
    <section role="alert" className="mx-auto flex max-w-md flex-col items-start gap-4 px-6 py-16">
      <title>Something went wrong · OneDesk</title>
      <WarningCircle aria-hidden className="text-destructive size-8" />
      <h1 className="text-h1">This page didn&apos;t load</h1>
      <p className="text-muted-foreground">
        {offline
          ? "We couldn't reach the OneDesk server. Check your connection and try again."
          : "Check your connection and try again. If it keeps happening, tell us."}
      </p>
      {offline && dev ? (
        <div className="border-border bg-muted text-small w-full rounded-lg border p-3">
          <p className="font-semibold">For developers</p>
          <p className="text-muted-foreground">
            The browser couldn&apos;t reach <code className="break-all">{api}</code>. Is the API
            running (<code>pnpm dev</code>)? Open{" "}
            <a className="text-foreground underline" href={health} target="_blank" rel="noreferrer">
              {health}
            </a>{" "}
            to check. If it answers, make sure <code>WEB_URL</code> in <code>.env</code> matches
            this page&apos;s address exactly, then restart.
          </p>
        </div>
      ) : null}
      <Button
        size="lg"
        onClick={() => {
          reset();
          void router.invalidate();
        }}
      >
        Try again
      </Button>
    </section>
  );
}
