import { cn } from "~/lib/utils";

const ROWS = 6;

/**
 * Compact dot-matrix bar chart (reference B KPI cards): one column per value, filled
 * from the bottom. `values = null` draws only faded dots (no data yet). Decorative:
 * the card says the numbers in words.
 */
export function DotSparkline({
  values,
  tone = "primary",
  className,
}: {
  values: number[] | null;
  tone?: "primary" | "highlight";
  className?: string;
}) {
  const columns = values?.length ?? 7;
  const max = Math.max(1, ...(values ?? [0]));
  const gap = 6;
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${columns * gap} ${ROWS * gap}`}
      className={cn("h-12 w-auto", className)}
    >
      {Array.from({ length: columns }, (_, c) => {
        const value = values?.[c] ?? 0;
        const filled = value > 0 ? Math.max(1, Math.round((value / max) * ROWS)) : 0;
        return Array.from({ length: ROWS }, (_, r) => {
          const on = ROWS - r <= filled;
          return (
            <circle
              key={`${c}-${r}`}
              cx={c * gap + gap / 2}
              cy={r * gap + gap / 2}
              r={1.9}
              className={
                on ? (tone === "primary" ? "fill-chart-1" : "fill-chart-2") : "fill-chart-5"
              }
            />
          );
        });
      })}
    </svg>
  );
}
