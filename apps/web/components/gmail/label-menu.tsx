"use client";

import { Label as LabelIcon, Plus } from "iconoir-react";
import { useState, type FormEvent } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Input } from "~/components/ui/input";
import { useCreateLabel } from "~/hooks/api/compose";
import { useLabels } from "~/hooks/api/gmail";
import { errorMessage } from "~/lib/error-message";

/**
 * Gmail labels with a tick for each one the conversation has (DESIGN §5 thread bar),
 * and "New label…", which creates one in Gmail and puts it on this conversation.
 */
export function LabelMenu({
  labelIds,
  onToggle,
}: {
  labelIds: string[];
  onToggle: (labelId: string, on: boolean) => void;
}) {
  const labels = useLabels();
  const [creating, setCreating] = useState(false);
  return (
    <>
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
            <p className="text-small text-muted-foreground px-2 py-1.5">No labels yet.</p>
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
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setCreating(true)}>
            <Plus aria-hidden /> New label…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <NewLabelDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(id) => onToggle(id, true)}
      />
    </>
  );
}

function NewLabelDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (labelId: string) => void;
}) {
  const create = useCreateLabel();
  const [name, setName] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    create.mutate(name.trim(), {
      onSuccess: (label) => {
        onCreated(label.id);
        setName("");
        onOpenChange(false);
      },
    });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) create.reset();
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>New label</DialogTitle>
            <DialogDescription>
              It&apos;s created in Gmail and added to this conversation.
            </DialogDescription>
          </DialogHeader>
          <Input
            aria-label="Label name"
            value={name}
            maxLength={100}
            autoFocus
            onChange={(e) => setName(e.target.value)}
          />
          {create.isError ? (
            <p role="alert" className="text-small text-destructive">
              {errorMessage(create.error, "That label wasn't created. Try again.")}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || create.isPending}>
              {create.isPending ? "Creating…" : "Create and add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
