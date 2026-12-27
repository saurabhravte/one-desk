import { createFileRoute } from "@tanstack/react-router";
import { Mail } from "iconoir-react";

/** The reading pane before a conversation is picked (wide screens only). */
export const Route = createFileRoute("/inbox/")({
  component: () => (
    <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 p-10 text-center">
      <Mail aria-hidden className="size-8" />
      <p>Pick a conversation to read it here.</p>
      <p className="text-small">
        Tip: use ↑ and ↓ (or j and k) to move, Enter to open, e to archive.
      </p>
    </div>
  ),
});
