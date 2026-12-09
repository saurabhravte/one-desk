import { ArrowDown, ArrowUp } from "iconoir-react";
import { changeLabel } from "~/lib/activity";
import { cn } from "~/lib/utils";

/** "▲ +40% vs last week": arrow + sign + words, never colour alone (DESIGN §2). */
export function ChangeLine({
  current,
  previous,
  suffix = "vs last week",
}: {
  current: number;
  previous: number;
  suffix?: string;
}) {
  const { text, direction } = changeLabel(current, previous);
  return (
    <p className="text-meta text-muted-foreground flex items-center gap-1">
      <span
        className={cn(
          "inline-flex items-center gap-0.5 font-semibold",
          direction === "up" && "text-success",
          direction === "down" && "text-destructive",
        )}
      >
        {direction === "up" ? <ArrowUp aria-hidden className="size-3.5" /> : null}
        {direction === "down" ? <ArrowDown aria-hidden className="size-3.5" /> : null}
        {text}
      </span>
      {direction === "flat" ? null : <span>{suffix}</span>}
    </p>
  );
}
