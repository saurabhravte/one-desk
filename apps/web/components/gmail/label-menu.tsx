"use client";

import { Label as LabelIcon } from "iconoir-react";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { useLabels } from "~/hooks/api/gmail";

/** Gmail labels with a tick for each one the conversation has (DESIGN §5 thread bar). */
export function LabelMenu({
  labelIds,
  onToggle,
}: {
  labelIds: string[];
  onToggle: (labelId: string, on: boolean) => void;
}) {
  const labels = useLabels();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Labels">
          <LabelIcon aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 w-56 overflow-y-auto">
        <DropdownMenuLabel>Labels</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {labels.isPending ? (
          <p className="text-small text-muted-foreground px-2 py-1.5">Loading…</p>
        ) : labels.isError ? (
          <p className="text-small text-muted-foreground px-2 py-1.5">Labels didn&apos;t load.</p>
        ) : labels.data.length === 0 ? (
          <p className="text-small text-muted-foreground px-2 py-1.5">
            No labels yet. Create them in Gmail.
          </p>
        ) : (
          labels.data.map((l) => (
            <DropdownMenuCheckboxItem
              key={l.id}
              checked={labelIds.includes(l.id)}
              onCheckedChange={(on) => onToggle(l.id, on === true)}
            >
              {l.name}
            </DropdownMenuCheckboxItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}