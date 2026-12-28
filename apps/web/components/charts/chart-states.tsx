"use client";

import { RefreshDouble, StatsReport, WarningCircle } from "iconoir-react";
import { Component, type ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";

/**
 * Shared states for every EvilCharts chart (DESIGN §8): the same height as the chart
 * they stand in for, so the page doesn't jump, and plain words. Loading uses the
 * chart's own animated skeleton (`isLoading`); these cover empty and error.
 */

export function ChartEmpty({ message, className }: { message: string; className?: string }) {
  return (
    <div
      className={cn(
        "text-muted-foreground flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-6 text-center",
        className,
      )}
    >
      <StatsReport aria-hidden className="size-6" />
      <p className="text-small">{message}</p>
    </div>
  );
}

export function ChartError({
  message,
  onRetry,
  className,
}: {
  message: string;
  onRetry?: (() => void) | undefined;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-lg border p-6 text-center",
        className,
      )}
    >
      <WarningCircle aria-hidden className="text-destructive size-6" />
      <p className="text-small">{message}</p>
      {onRetry ? (
        <Button size="sm" variant="outline" onClick={onRetry}>
          <RefreshDouble aria-hidden />
          Try again
        </Button>
      ) : null}
    </div>
  );
}

type BoundaryProps = {
  children: ReactNode;
  /** What to show instead; gets a way to try drawing the chart again. */
  fallback: (retry: () => void) => ReactNode;
};

/**
 * Catches a chart that fails to draw (or whose code fails to load), so one broken
 * chart never takes the page with it. The data stays available as the hidden table.
 */
export class ChartBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.warn(
      `[chart] Could not draw a chart: ${error instanceof Error ? error.name : "error"}`,
    );
  }

  private retry = () => this.setState({ failed: false });

  override render() {
    return this.state.failed ? this.props.fallback(this.retry) : this.props.children;
  }
}
