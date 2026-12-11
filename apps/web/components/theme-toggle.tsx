"use client";

import { Computer, HalfMoon, SunLight } from "iconoir-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";

const OPTIONS = [
  { value: "light", label: "Light", Icon: SunLight },
  { value: "dark", label: "Dark", Icon: HalfMoon },
  { value: "system", label: "System", Icon: Computer },
] as const;

type ThemeChoice = (typeof OPTIONS)[number]["value"];

const noop = () => () => {};
/** true in the browser after hydration, false on the server and during hydration. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

/**
 * Light / Dark / System (DESIGN §2: system is the default). The saved choice only
 * exists in the browser, so nothing is shown as selected until after hydration.
 */
export function ThemeToggle({
  showLabels = false,
  className,
}: {
  showLabels?: boolean;
  className?: string;
}) {
  const { theme, setTheme } = useTheme();
  const hydrated = useHydrated();
  const current: ThemeChoice | "" =
    hydrated && (theme === "light" || theme === "dark" || theme === "system") ? theme : "";

  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      aria-label="Colour theme"
      value={current}
      onValueChange={(value) => {
        // Radix sends "" when the active item is pressed again: keep the choice.
        if (value) setTheme(value);
      }}
      className={cn("bg-card", className)}
    >
      {OPTIONS.map(({ value, label, Icon }) => (
        <ToggleGroupItem
          key={value}
          value={value}
          aria-label={showLabels ? undefined : label}
          title={showLabels ? undefined : label}
          className="min-h-9 min-w-9 px-2.5"
        >
          <Icon aria-hidden />
          {showLabels ? <span className="text-label">{label}</span> : null}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
