"use client";

import { useClerk } from "@clerk/nextjs";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Computer, HalfMoon, NavArrowRight, SunLight, WarningTriangle } from "iconoir-react";
import { useTheme } from "next-themes";
import { useId, useMemo, useState, type ReactNode } from "react";
import { ListSkeleton, Problem } from "~/components/apps/shared";
import { SignedInDevices } from "~/components/auth/signed-in-devices";
import { useShortcuts } from "~/components/shortcuts/shortcuts-provider";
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
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { useHealth } from "~/hooks/api/health";
import { settingsOptions, useUpdateSettings, type SettingsChange } from "~/hooks/api/settings";
import { browserTimeZone } from "~/hooks/use-time-zone-sync";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { QUERY_TIMES } from "~/lib/query-client";
import { cn } from "~/lib/utils";
import { useTRPC, useTRPCClient } from "~/trpc/client";

/** Must match DELETE_ACCOUNT_CONFIRMATION in the API. */
export const DELETE_PHRASE = "Delete my account";

const WEEK_STARTS = [
  { value: 1, label: "Monday" },
  { value: 0, label: "Sunday" },
  { value: 6, label: "Saturday" },
];
const UNDO_SECONDS = [0, 5, 10, 20, 30];

function zones(): string[] {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return ["UTC"];
  }
}

/**
 * /app/settings (T7.5): appearance, calendar, time zone, email, assistant & plan,
 * shortcuts and account. Every change saves at once, says so, and can be undone from
 * History. A time zone picked here stops the automatic one (D64).
 */
export function SettingsPage() {
  const trpc = useTRPC();
  const settings = useQuery(settingsOptions(trpc));
  const update = useUpdateSettings();
  const save = (change: SettingsChange, done = "Saved.") =>
    update.mutate(change, {
      onSuccess: () => notify.success(done),
      onError: (error) => notify.error(errorMessage(error, "That wasn't saved. Try again.")),
    });

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-6 px-4 pb-10 sm:px-6">
      <title>Settings · OneDesk</title>
      <header className="flex flex-col gap-1 pt-2">
        <h1 className="text-h1">Settings</h1>
        <p className="text-muted-foreground">
          Changes save straight away. You can undo any of them from History.
        </p>
      </header>
      {settings.isPending ? (
        <ListSkeleton />
      ) : settings.isError ? (
        <Problem message={errorMessage(settings.error)} onRetry={() => void settings.refetch()} />
      ) : (
        <>
          <Appearance value={settings.data.theme} onSave={save} />
          <Section title="Calendar">
            <Row label="Open the calendar in">
              {(id) => (
                <Select
                  value={settings.data.defaultCalendarView}
                  onValueChange={(v) => save({ defaultCalendarView: v as "week" | "month" })}
                >
                  <SelectTrigger id={id} className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="week">Week view</SelectItem>
                    <SelectItem value="month">Month view</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </Row>
            <Row label="Weeks start on">
              {(id) => (
                <Select
                  value={String(settings.data.weekStartsOn)}
                  onValueChange={(v) => save({ weekStartsOn: Number(v) })}
                >
                  <SelectTrigger id={id} className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WEEK_STARTS.map((d) => (
                      <SelectItem key={d.value} value={String(d.value)}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Row>
          </Section>
          <TimeZone zone={settings.data.timeZone} auto={settings.data.timeZoneAuto} onSave={save} />
          <Section title="Email">
            <Row
              label="Time to undo a send"
              hint="Sent mail waits this long, so you can press Undo."
            >
              {(id) => (
                <Select
                  value={String(settings.data.undoSendSeconds)}
                  onValueChange={(v) => save({ undoSendSeconds: Number(v) })}
                >
                  <SelectTrigger id={id} className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {UNDO_SECONDS.map((s) => (
                      <SelectItem key={s} value={String(s)}>
                        {s === 0 ? "Send at once" : `${s} seconds`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Row>
          </Section>
          <Section title="Assistant and plan">
            <LinkRow
              to="/settings/ai-key"
              label="Your AI key"
              hint="Use your own OpenAI, Gemini or Claude key."
            />
            <LinkRow
              to="/settings/billing"
              label="Plan and billing"
              hint="Your plan, today's use and payments."
            />
          </Section>
          <Shortcuts enabled={settings.data.shortcutsEnabled} onSave={save} />
          <Account />
        </>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="bg-card flex flex-col divide-y rounded-xl border">
      <h2 id={id} className="text-h3 px-5 py-4">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
      <div className="min-w-0">
        <Label htmlFor={id}>{label}</Label>
        {hint ? <p className="text-meta text-muted-foreground">{hint}</p> : null}
      </div>
      {children(id)}
    </div>
  );
}

function LinkRow({
  to,
  label,
  hint,
}: {
  to: "/settings/ai-key" | "/settings/billing";
  label: string;
  hint: string;
}) {
  return (
    <Link to={to} className="hover:bg-muted/50 flex items-center justify-between gap-3 px-5 py-4">
      <span>
        <span className="text-label block">{label}</span>
        <span className="text-meta text-muted-foreground">{hint}</span>
      </span>
      <NavArrowRight aria-hidden className="text-muted-foreground" />
    </Link>
  );
}

function Appearance({
  value,
  onSave,
}: {
  value: "system" | "light" | "dark";
  onSave: (change: SettingsChange, done?: string) => void;
}) {
  const { setTheme } = useTheme();
  const options = [
    { value: "light", label: "Light", Icon: SunLight },
    { value: "dark", label: "Dark", Icon: HalfMoon },
    { value: "system", label: "Match my device", Icon: Computer },
  ] as const;
  return (
    <Section title="Appearance">
      <div role="radiogroup" aria-label="Theme" className="flex flex-wrap gap-2 px-5 py-4">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => {
              setTheme(o.value);
              onSave({ theme: o.value }, "Theme saved.");
            }}
            className={cn(
              "text-small flex items-center gap-2 rounded-lg border px-4 py-2",
              value === o.value ? "border-primary bg-chip-primary" : "bg-background",
            )}
          >
            <o.Icon aria-hidden /> {o.label}
          </button>
        ))}
      </div>
    </Section>
  );
}

function TimeZone({
  zone,
  auto,
  onSave,
}: {
  zone: string;
  auto: boolean;
  onSave: (change: SettingsChange, done?: string) => void;
}) {
  const all = useMemo(() => zones(), []);
  const switchId = useId();
  const selectId = useId();
  const browser = browserTimeZone();
  return (
    <Section title="Time zone">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div>
          <Label htmlFor={switchId}>Set automatically</Label>
          <p className="text-meta text-muted-foreground">
            Uses this device&apos;s time zone{browser ? ` (${browser})` : ""}.
          </p>
        </div>
        <Switch
          id={switchId}
          checked={auto}
          onCheckedChange={(on) =>
            onSave(
              on && browser ? { timeZoneAuto: true, timeZone: browser } : { timeZoneAuto: on },
              on ? "Time zone follows this device." : "Time zone saved.",
            )
          }
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <Label htmlFor={selectId}>Your time zone</Label>
        <select
          id={selectId}
          value={zone}
          disabled={auto}
          onChange={(e) => onSave({ timeZone: e.target.value }, "Time zone saved.")}
          className="border-input bg-background text-small h-9 w-64 rounded-md border px-2 disabled:opacity-60"
        >
          {(all.includes(zone) ? all : [zone, ...all]).map((z) => (
            <option key={z} value={z}>
              {z.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </div>
    </Section>
  );
}

function Shortcuts({
  enabled,
  onSave,
}: {
  enabled: boolean;
  onSave: (change: SettingsChange, done?: string) => void;
}) {
  const id = useId();
  const shortcuts = useShortcuts();
  return (
    <Section title="Keyboard shortcuts">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div>
          <Label htmlFor={id}>Single-key shortcuts</Label>
          <p className="text-meta text-muted-foreground">
            Like c to write or g then i for Inbox. ⌘K and ⌘J always work.
          </p>
        </div>
        <Switch
          id={id}
          checked={enabled}
          onCheckedChange={(on) =>
            onSave({ shortcutsEnabled: on }, on ? "Shortcuts on." : "Shortcuts off.")
          }
        />
      </div>
      <div className="px-5 py-4">
        <Button variant="outline" onClick={() => shortcuts.open("help")}>
          See all shortcuts
        </Button>
      </div>
    </Section>
  );
}

function Account() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const { signOut } = useClerk();
  const me = useQuery({ ...trpc.auth.me.queryOptions(), ...QUERY_TIMES.account });
  const health = useHealth();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const inputId = useId();
  const remove = useMutation({
    mutationFn: () => client.user.deleteAccount.mutate({ confirmation: DELETE_PHRASE }),
    onSuccess: () => void signOut({ redirectUrl: "/" }),
    onError: (error) =>
      notify.error(errorMessage(error, "We couldn't delete your account. Try again.")),
  });
  const status = health.isPending
    ? "Checking…"
    : health.isError
      ? "Can't reach OneDesk right now"
      : "Connected";
  return (
    <Section title="Account">
      <dl className="text-label grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 px-5 py-4">
        <dt className="text-muted-foreground">Signed in as</dt>
        <dd className="break-all">{me.data?.user.email ?? "…"}</dd>
        <dt className="text-muted-foreground">OneDesk servers</dt>
        <dd aria-live="polite">{status}</dd>
      </dl>
      <div className="px-5 py-4">
        <SignedInDevices />
      </div>
      <div className="flex flex-col gap-3 px-5 py-4">
        <div>
          <h3 className="text-label">Delete your account</h3>
          <p className="text-small text-muted-foreground">
            Removes your OneDesk account and everything OneDesk keeps for you. Your mail, events and
            files stay in Google and your other apps.
          </p>
        </div>
        <Button variant="destructive" className="self-start" onClick={() => setOpen(true)}>
          Delete account…
        </Button>
      </div>
      <AlertDialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setTyped("");
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              This can&apos;t be undone. Connected apps are disconnected, and your history,
              assistant conversations and keys are deleted. Pro ends without a refund for the rest
              of the month.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={inputId}>
              Type <strong>{DELETE_PHRASE}</strong> to confirm
            </Label>
            <Input id={inputId} value={typed} onChange={(e) => setTyped(e.target.value)} />
          </div>
          <p className="text-small text-destructive flex items-start gap-2">
            <WarningTriangle aria-hidden className="mt-0.5 shrink-0" />
            You&apos;ll be signed out straight away.
          </p>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep my account</AlertDialogCancel>
            <AlertDialogAction
              disabled={typed !== DELETE_PHRASE || remove.isPending}
              onClick={(e) => {
                e.preventDefault();
                remove.mutate();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {remove.isPending ? "Deleting…" : "Delete account"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}
