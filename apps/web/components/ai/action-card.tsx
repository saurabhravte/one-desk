"use client";

import { Calendar, CheckCircle, Mail, VideoCamera, WarningTriangle, Xmark } from "iconoir-react";
import { useId, useState, type FormEvent } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Textarea } from "~/components/ui/textarea";
import { useActionDecision, type AgentAction, type AgentMessage } from "~/hooks/api/ai";
import { dateKey, timeKey, zonedInstant } from "~/lib/calendar-dates";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { cn } from "~/lib/utils";

type EmailAction = Extract<AgentAction, { kind: "email" }>;
type EventAction = Extract<AgentAction, { kind: "event" }>;

/**
 * A proposed email or event (T5.5–T5.7, D18). Nothing happens until the person presses
 * Approve and confirms; then OneDesk runs exactly what the card shows. Recipients the
 * person has never exchanged mail with are flagged (T5.9).
 */
export function ActionCard({ message, sessionId }: { message: AgentMessage; sessionId: string }) {
  const action = message.action!;
  const decide = useActionDecision(sessionId);
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const headingId = useId();
  const status = message.actionStatus ?? "pending";
  const busy = decide.approve.isPending || decide.deny.isPending || status === "running";

  const approve = () => {
    setConfirming(false);
    decide.approve.mutate(message.id, {
      onSuccess: ({ message: m }) => {
        if (m.actionStatus === "done") notify.success(m.content);
        else if (m.error) notify.error(m.error);
      },
      onError: (error) => notify.error(errorMessage(error, "That didn't go through. Try again.")),
    });
  };
  const cancel = () =>
    decide.deny.mutate(message.id, {
      onSuccess: () => notify.success("Cancelled. Nothing was sent."),
      onError: (error) => notify.error(errorMessage(error, "We couldn't cancel that. Try again.")),
    });

  const title = action.kind === "email" ? "Email to send" : "Event to add";
  const Icon = action.kind === "email" ? Mail : Calendar;

  return (
    <article
      aria-labelledby={headingId}
      className={cn(
        "bg-card flex flex-col gap-3 rounded-xl border p-4",
        status === "pending" && "border-highlight/50",
      )}
    >
      <header className="flex items-center justify-between gap-2">
        <h3 id={headingId} className="text-label flex items-center gap-2">
          <Icon aria-hidden className="text-highlight" />
          {title}
        </h3>
        <StatusChip status={status} />
      </header>

      {editing && status === "pending" ? (
        action.kind === "email" ? (
          <EmailEditor
            action={action}
            busy={decide.edit.isPending}
            onCancel={() => setEditing(false)}
            onSave={(email) =>
              decide.edit.mutate(
                { messageId: message.id, email },
                {
                  onSuccess: () => setEditing(false),
                  onError: (error) =>
                    notify.error(errorMessage(error, "We couldn't save those changes.")),
                },
              )
            }
          />
        ) : (
          <EventEditor
            action={action}
            busy={decide.edit.isPending}
            onCancel={() => setEditing(false)}
            onSave={(event) =>
              decide.edit.mutate(
                { messageId: message.id, event },
                {
                  onSuccess: () => setEditing(false),
                  onError: (error) =>
                    notify.error(errorMessage(error, "We couldn't save those changes.")),
                },
              )
            }
          />
        )
      ) : action.kind === "email" ? (
        <EmailPreview action={action} />
      ) : (
        <EventPreview action={action} />
      )}

      {status === "done" ? (
        <p className="text-small text-success flex items-center gap-2">
          <CheckCircle aria-hidden /> {message.content}
        </p>
      ) : null}
      {status === "failed" && message.error ? (
        <p role="alert" className="text-small text-destructive flex items-center gap-2">
          <WarningTriangle aria-hidden /> {message.error}
        </p>
      ) : null}

      {status === "pending" && !editing ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={() => setConfirming(true)}>
            {decide.approve.isPending ? "Working…" : "Approve…"}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={cancel}>
            Cancel
          </Button>
        </div>
      ) : null}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmTitle(action)}</AlertDialogTitle>
            <AlertDialogDescription>{confirmText(action)}</AlertDialogDescription>
          </AlertDialogHeader>
          {action.unfamiliar.length > 0 ? (
            <p className="text-small text-destructive flex items-start gap-2">
              <WarningTriangle aria-hidden className="mt-0.5 shrink-0" />
              You&apos;ve never exchanged mail with {action.unfamiliar.join(", ")}. Check{" "}
              {action.unfamiliar.length === 1 ? "this address" : "these addresses"} before you go
              ahead.
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction onClick={approve}>
              {action.kind === "email" ? "Send" : "Add event"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}

function confirmTitle(action: AgentAction): string {
  if (action.kind === "email") {
    const all = [...action.to, ...action.cc];
    return `Send this email to ${all.length === 1 ? all[0] : `${all.length} people`}?`;
  }
  return action.guests.length
    ? `Add “${action.title}” and invite ${action.guests.length === 1 ? action.guests[0] : `${action.guests.length} people`}?`
    : `Add “${action.title}” to your calendar?`;
}

function confirmText(action: AgentAction): string {
  if (action.kind === "email") return "It goes from your Gmail straight away, exactly as shown.";
  return action.guests.length
    ? "Google emails the invitation to your guests straight away."
    : "It goes into your Google Calendar straight away.";
}

const STATUS: Record<NonNullable<AgentMessage["actionStatus"]>, { label: string; tone: string }> = {
  pending: { label: "Waiting for you", tone: "bg-highlight/15 text-foreground" },
  running: { label: "Working…", tone: "bg-muted text-muted-foreground" },
  done: { label: "Done", tone: "bg-success/15 text-foreground" },
  denied: { label: "Cancelled", tone: "bg-muted text-muted-foreground" },
  failed: { label: "Didn't go through", tone: "bg-destructive/15 text-foreground" },
  expired: { label: "Expired", tone: "bg-muted text-muted-foreground" },
};

function StatusChip({ status }: { status: NonNullable<AgentMessage["actionStatus"]> }) {
  const s = STATUS[status];
  return <span className={cn("text-meta rounded-full px-2 py-0.5", s.tone)}>{s.label}</span>;
}

function People({
  label,
  list,
  unfamiliar,
}: {
  label: string;
  list: string[];
  unfamiliar: string[];
}) {
  if (list.length === 0) return null;
  const strange = new Set(unfamiliar.map((u) => u.toLowerCase()));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <dt className="text-meta text-muted-foreground w-16 shrink-0">{label}</dt>
      <dd className="flex flex-wrap gap-1.5">
        {list.map((email) =>
          strange.has(email.toLowerCase()) ? (
            <span
              key={email}
              className="text-small border-destructive/60 text-destructive flex items-center gap-1 rounded-full border px-2 py-0.5"
            >
              <WarningTriangle aria-hidden className="size-3.5" />
              {email}
              <span className="sr-only">(new to you)</span>
            </span>
          ) : (
            <span key={email} className="text-small bg-muted rounded-full px-2 py-0.5">
              {email}
            </span>
          ),
        )}
      </dd>
    </div>
  );
}

function EmailPreview({ action }: { action: EmailAction }) {
  return (
    <dl className="flex flex-col gap-2">
      <People label="To" list={action.to} unfamiliar={action.unfamiliar} />
      <People label="Cc" list={action.cc} unfamiliar={action.unfamiliar} />
      {action.inReplyTo ? (
        <div className="flex gap-1.5">
          <dt className="text-meta text-muted-foreground w-16 shrink-0">Reply to</dt>
          <dd className="text-small">“{action.inReplyTo.subject || "(no subject)"}”</dd>
        </div>
      ) : null}
      <div className="flex gap-1.5">
        <dt className="text-meta text-muted-foreground w-16 shrink-0">Subject</dt>
        <dd className="text-label">{action.subject || "(no subject)"}</dd>
      </div>
      <dd className="bg-muted/50 text-small max-h-64 overflow-y-auto rounded-lg p-3 whitespace-pre-wrap">
        {action.body}
      </dd>
    </dl>
  );
}

function when(action: EventAction): string {
  if (action.allDay) {
    const fmt = (d: string) =>
      new Intl.DateTimeFormat(undefined, {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(new Date(`${d}T00:00:00Z`));
    return action.start === action.end
      ? `${fmt(action.start)}, all day`
      : `${fmt(action.start)} – ${fmt(action.end)}, all day`;
  }
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: action.timeZone,
  }).formatRange(new Date(action.start), new Date(action.end));
}

function EventPreview({ action }: { action: EventAction }) {
  return (
    <dl className="flex flex-col gap-2">
      <div className="flex gap-1.5">
        <dt className="text-meta text-muted-foreground w-16 shrink-0">Title</dt>
        <dd className="text-label">{action.title}</dd>
      </div>
      <div className="flex gap-1.5">
        <dt className="text-meta text-muted-foreground w-16 shrink-0">When</dt>
        <dd className="text-small">{when(action)}</dd>
      </div>
      <People label="Guests" list={action.guests} unfamiliar={action.unfamiliar} />
      {action.location ? (
        <div className="flex gap-1.5">
          <dt className="text-meta text-muted-foreground w-16 shrink-0">Where</dt>
          <dd className="text-small">{action.location}</dd>
        </div>
      ) : null}
      {action.meet ? (
        <dd className="text-small flex items-center gap-2">
          <VideoCamera aria-hidden /> A Google Meet link is added
        </dd>
      ) : null}
    </dl>
  );
}

const splitEmails = (text: string) =>
  text
    .split(/[\s,;]+/)
    .map((e) => e.trim())
    .filter(Boolean);

function EmailEditor({
  action,
  busy,
  onSave,
  onCancel,
}: {
  action: EmailAction;
  busy: boolean;
  onSave: (email: { to: string[]; cc: string[]; subject: string; body: string }) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [to, setTo] = useState(action.to.join(", "));
  const [cc, setCc] = useState(action.cc.join(", "));
  const [subject, setSubject] = useState(action.subject);
  const [body, setBody] = useState(action.body);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave({ to: splitEmails(to), cc: splitEmails(cc), subject, body });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field id={`${id}-to`} label="To">
        <Input id={`${id}-to`} value={to} onChange={(e) => setTo(e.target.value)} />
      </Field>
      <Field id={`${id}-cc`} label="Cc">
        <Input id={`${id}-cc`} value={cc} onChange={(e) => setCc(e.target.value)} />
      </Field>
      <Field id={`${id}-subject`} label="Subject">
        <Input id={`${id}-subject`} value={subject} onChange={(e) => setSubject(e.target.value)} />
      </Field>
      <Field id={`${id}-body`} label="Message">
        <Textarea
          id={`${id}-body`}
          value={body}
          rows={8}
          onChange={(e) => setBody(e.target.value)}
        />
      </Field>
      <EditorButtons busy={busy} onCancel={onCancel} />
    </form>
  );
}

function EventEditor({
  action,
  busy,
  onSave,
  onCancel,
}: {
  action: EventAction;
  busy: boolean;
  onSave: (event: {
    title: string;
    start: string;
    end: string;
    guests: string[];
    location: string;
    meet: boolean;
  }) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const tz = action.timeZone;
  const local = (iso: string) =>
    action.allDay ? `${iso}T09:00` : `${dateKey(new Date(iso), tz)}T${timeKey(new Date(iso), tz)}`;
  const [title, setTitle] = useState(action.title);
  const [start, setStart] = useState(local(action.start));
  const [end, setEnd] = useState(local(action.allDay ? action.end : action.end));
  const [guests, setGuests] = useState(action.guests.join(", "));
  const [location, setLocation] = useState(action.location);
  const [meet, setMeet] = useState(action.meet);
  const instant = (value: string) => {
    const [day, time] = value.split("T");
    return zonedInstant(day!, time ?? "00:00", tz).toISOString();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave({
      title,
      start: instant(start),
      end: instant(end),
      guests: splitEmails(guests),
      location,
      meet,
    });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field id={`${id}-title`} label="Title">
        <Input id={`${id}-title`} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${id}-start`} label="Starts">
          <Input
            id={`${id}-start`}
            type="datetime-local"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </Field>
        <Field id={`${id}-end`} label="Ends">
          <Input
            id={`${id}-end`}
            type="datetime-local"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </Field>
      </div>
      <Field id={`${id}-guests`} label="Guests">
        <Input id={`${id}-guests`} value={guests} onChange={(e) => setGuests(e.target.value)} />
      </Field>
      <Field id={`${id}-where`} label="Where">
        <Input id={`${id}-where`} value={location} onChange={(e) => setLocation(e.target.value)} />
      </Field>
      <div className="flex items-center gap-2">
        <Checkbox id={`${id}-meet`} checked={meet} onCheckedChange={(v) => setMeet(v === true)} />
        <Label htmlFor={`${id}-meet`} className="font-normal">
          Add a Google Meet video call
        </Label>
      </div>
      <p className="text-meta text-muted-foreground">Times are in {tz}.</p>
      <EditorButtons busy={busy} onCancel={onCancel} />
    </form>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function EditorButtons({ busy, onCancel }: { busy: boolean; onCancel: () => void }) {
  return (
    <div className="flex gap-2">
      <Button type="submit" size="sm" disabled={busy}>
        {busy ? "Saving…" : "Save changes"}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
        <Xmark aria-hidden /> Discard changes
      </Button>
    </div>
  );
}