import { Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { WarningCircle } from "iconoir-react";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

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

/** A route failed to load. Plain words, a retry, never internals (DESIGN §11). */
export function RouteError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <section role="alert" className="mx-auto flex max-w-md flex-col items-start gap-4 px-6 py-16">
      <title>Something went wrong · OneDesk</title>
      <WarningCircle aria-hidden className="text-destructive size-8" />
      <h1 className="text-h1">This page didn&apos;t load</h1>
      <p className="text-muted-foreground">
        Check your connection and try again. If it keeps happening, tell us.
      </p>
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
