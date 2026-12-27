"use client";

import { WarningCircle } from "iconoir-react";
import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import { RecipientField } from "~/components/compose/recipient-field";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";
import { errorMessage } from "~/lib/error-message";
import {
  fieldsFromDraft,
  withGuests,
  withStart,
  type EventDraft,
  type EventFieldsInput,
} from "./event-form";

/**
 * The event form (T4.5). "quick": title, day and times, guests and Meet (the popover
 * on the grid); "full": also all day, location and notes (the sheet). Saving with
 * guests says plainly that Google will email them.
 */
export function EventEditor({
  initial,
  variant,
  isNew,
  timeZone,
  onSave,
  onCancel,
  onMoreOptions,
}: {
  initial: EventDraft;
  variant: "quick" | "full";
  isNew: boolean;
  timeZone: string;
  /** Resolves when saved; a rejection is shown in the form. */
  onSave: (fields: EventFieldsInput) => Promise<unknown>;
  onCancel: () => void;
  onMoreOptions?: (draft: EventDraft) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<EventDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const full = variant === "full";
  const guests = draft.guests.length;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    const result = fieldsFromDraft(draft, timeZone);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave(result.fields);
    } catch (err) {
      setError(errorMessage(err, "We couldn't save the event. Try again."));
      setSaving(false);
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void submit();
    }
  };

  const saveLabel = guests === 0 ? "Save" : isNew ? "Save and invite" : "Save and update guests";

  return (
    <form
      onSubmit={submit}
      onKeyDown={onKeyDown}
      aria-label={isNew ? "New event" : "Edit event"}
      className="flex flex-col gap-3"
      noValidate
    >
      <Input
        aria-label="Title"
        placeholder="Add a title"
        value={draft.title}
        maxLength={1024}
        autoFocus
        onChange={(e) => set({ title: e.target.value })}
        className="text-label"
      />

      {full ? (
        <div className="flex items-center gap-2">
          <Switch
            id={`${id}-allday`}
            checked={draft.allDay}
            onCheckedChange={(allDay) => set({ allDay })}
          />
          <Label htmlFor={`${id}-allday`}>All day</Label>
        </div>
      ) : null}

      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">When</legend>
        {full ? (
          <>
            <div className="flex items-center gap-2">
              <span className="text-meta text-muted-foreground w-12 shrink-0">
                {draft.allDay ? "From" : "Starts"}
              </span>
              <Input
                type="date"
                aria-label="Start date"
                value={draft.startDay}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setDraft((d) => withStart(d, e.target.value, d.startTime, timeZone));
                }}
                className="min-w-0 flex-1"
              />
              {!draft.allDay ? (
                <Input
                  type="time"
                  aria-label="Start time"
                  value={draft.startTime}
                  step={300}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setDraft((d) => withStart(d, d.startDay, e.target.value, timeZone));
                  }}
                  className="w-32 shrink-0"
                />
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-meta text-muted-foreground w-12 shrink-0">
                {draft.allDay ? "To" : "Ends"}
              </span>
              <Input
                type="date"
                aria-label={draft.allDay ? "Last day" : "End date"}
                value={draft.endDay}
                onChange={(e) => {
                  if (e.target.value) set({ endDay: e.target.value });
                }}
                className="min-w-0 flex-1"
              />
              {!draft.allDay ? (
                <Input
                  type="time"
                  aria-label="End time"
                  value={draft.endTime}
                  step={300}
                  onChange={(e) => set({ endTime: e.target.value })}
                  className="w-32 shrink-0"
                />
              ) : null}
            </div>
          </>
        ) : (
          <>
            <Input
              type="date"
              aria-label="Date"
              value={draft.startDay}
              onChange={(e) => {
                if (!e.target.value) return;
                const day = e.target.value;
                setDraft((d) => ({ ...d, startDay: day, endDay: day }));
              }}
            />
            <div className="flex items-center gap-2">
              <Input
                type="time"
                aria-label="Start time"
                value={draft.startTime}
                step={300}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setDraft((d) => withStart(d, d.startDay, e.target.value, timeZone));
                }}
                className="min-w-0 flex-1"
              />
              <span aria-hidden className="text-muted-foreground">
                –
              </span>
              <Input
                type="time"
                aria-label="End time"
                value={draft.endTime}
                step={300}
                onChange={(e) => set({ endTime: e.target.value })}
                className="min-w-0 flex-1"
              />
            </div>
          </>
        )}
      </fieldset>

      <RecipientField
        label="Guests"
        value={draft.guests}
        onChange={(next) => setDraft((d) => withGuests(d, next))}
      />

      <div className="flex items-center gap-2">
        <Switch
          id={`${id}-meet`}
          checked={draft.meet}
          onCheckedChange={(meet) => set({ meet, meetTouched: true })}
        />
        <Label htmlFor={`${id}-meet`}>Add Google Meet video call</Label>
      </div>

      {full ? (
        <>
          <Input
            aria-label="Location"
            placeholder="Add a place"
            value={draft.location}
            maxLength={1024}
            onChange={(e) => set({ location: e.target.value })}
          />
          <Textarea
            aria-label="Notes"
            placeholder="Add notes"
            value={draft.description}
            maxLength={8192}
            rows={4}
            onChange={(e) => set({ description: e.target.value })}
          />
        </>
      ) : null}

      {guests > 0 ? (
        <p className="text-meta text-muted-foreground">
          {isNew
            ? `Google will email ${guests === 1 ? "this person" : `these ${guests} people`} an invitation.`
            : "Google will email the guests about the change."}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-meta text-destructive flex items-center gap-2">
          <WarningCircle aria-hidden className="size-4 shrink-0" />
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {onMoreOptions ? (
          <Button
            type="button"
            variant="ghost"
            size={full ? "default" : "sm"}
            className="mr-auto"
            onClick={() => onMoreOptions(draft)}
          >
            More options
          </Button>
        ) : null}
        <Button type="button" variant="outline" size={full ? "default" : "sm"} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size={full ? "default" : "sm"} disabled={saving}>
          {saving ? "Saving…" : saveLabel}
        </Button>
      </div>
    </form>
  );
}
