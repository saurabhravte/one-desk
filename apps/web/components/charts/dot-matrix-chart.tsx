import type { ActivityDay } from "~/lib/activity";

const ROWS = 10;

/**
 * Stacked dot-matrix columns (reference B "forecast" chart), one per day: the
 * assistant's actions (violet) under yours (orange). Days after today are faded,
 * with a "Today" divider. Screen readers get a table of the same numbers.
 */
export function DotMatrixChart({
  days,
  today,
  label,
  formatDay,
}: {
  days: ActivityDay[];
  today: string;
  label: string;
  formatDay: (date: string) => string;
}) {
  if (days.length === 0) return null;
  const max = Math.max(1, ...days.map((d) => d.you + d.assistant));
  const perDot = Math.max(1, Math.ceil(max / ROWS));
  const todayIndex = days.findIndex((d) => d.date === today);
  // First day, today and last day; an edge label too close to "Today" is dropped.
  const room = Math.max(2, Math.ceil(days.length / 5));
  const ticks = [0, todayIndex, days.length - 1].filter(
    (i, n, all) =>
      i >= 0 &&
      all.indexOf(i) === n &&
      (i === todayIndex || todayIndex < 0 || Math.abs(i - todayIndex) >= room),
  );

  return (
    <figure className="flex flex-col gap-2">
      {/* HTML dots, not a stretched SVG, so they stay round at any width. */}
      <div role="img" aria-label={label} className="relative flex h-48 w-full">
        {days.map((day) => {
          const future = day.date > today;
          const assistantDots = Math.ceil(day.assistant / perDot);
          const youDots = Math.ceil(day.you / perDot);
          return (
            <div
              key={day.date}
              className="flex min-w-0 flex-1 flex-col items-center justify-between px-px"
            >
              {Array.from({ length: ROWS }, (_, r) => {
                const fromBottom = ROWS - r;
                const fill = future
                  ? "bg-chart-5 opacity-60"
                  : fromBottom <= assistantDots
                    ? "bg-chart-2"
                    : fromBottom <= assistantDots + youDots
                      ? "bg-chart-1"
                      : "bg-chart-5";
                return (
                  <span key={r} className={`aspect-square w-full max-w-2.5 rounded-full ${fill}`} />
                );
              })}
            </div>
          );
        })}
        {todayIndex >= 0 && todayIndex < days.length - 1 ? (
          <span
            aria-hidden
            className="bg-foreground absolute -top-1 -bottom-1 w-px"
            style={{ left: `${((todayIndex + 1) / days.length) * 100}%` }}
          />
        ) : null}
      </div>
      <div className="text-meta text-muted-foreground relative h-4" aria-hidden>
        {ticks.map((i) => (
          <span
            key={i}
            className={
              i === todayIndex
                ? "text-foreground absolute font-semibold whitespace-nowrap"
                : "absolute whitespace-nowrap"
            }
            style={{
              left: `${((i + 0.5) / days.length) * 100}%`,
              transform:
                i === 0
                  ? "translateX(-10%)"
                  : i === days.length - 1
                    ? "translateX(-90%)"
                    : "translateX(-50%)",
            }}
          >
            {i === todayIndex ? "Today" : formatDay(days[i]!.date)}
          </span>
        ))}
      </div>
      <figcaption className="text-meta text-muted-foreground">
        Each dot is {perDot === 1 ? "one action" : `${perDot} actions`}.
      </figcaption>
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">You</th>
              <th scope="col">Assistant</th>
            </tr>
          </thead>
          <tbody>
            {days
              .filter((d) => d.date <= today)
              .map((d) => (
                <tr key={d.date}>
                  <th scope="row">{formatDay(d.date)}</th>
                  <td>{d.you}</td>
                  <td>{d.assistant}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
