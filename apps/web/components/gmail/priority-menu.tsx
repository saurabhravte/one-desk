"use client";

import { PriorityHigh } from "iconoir-react";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { useSetPriority, type PriorityLevel } from "~/hooks/api/gmail";

const LEVELS: { level: PriorityLevel; label: string }[] = [
  { level: "urgent", label: "Urgent" },
  { level: "important", label: "Important" },
  { level: "normal", label: "Normal" },
  { level: "low", label: "Low" },
];

/**
 * The conversation's priority (T5.2): set by the assistant when it sorts new mail, and
 * yours to change. Your choice sticks: the assistant never sorts it again.
 */
export function PriorityMenu({
  threadId,
  priority,
}: {
  threadId: string;
  priority: PriorityLevel | null;
}) {
  const setPriority = useSetPriority();
  const current = LEVELS.find((l) => l.level === priority)?.label ?? "Not sorted";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={`Priority: ${current}. Change`}>
          <PriorityHigh aria-hidden />
          <span className="hidden sm:inline">{current}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        <DropdownMenuLabel>Priority</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          value={priority ?? ""}
          onValueChange={(value) => setPriority.mutate({ threadId, level: value as PriorityLevel })}
        >
          {LEVELS.map((l) => (
            <DropdownMenuRadioItem key={l.level} value={l.level}>
              {l.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
