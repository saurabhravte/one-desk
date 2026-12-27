"use client";

import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Calendar,
  ClockRotateRight,
  Computer,
  EditPencil,
  HalfMoon,
  HomeSimple,
  KeyCommand,
  LightBulb,
  Mail,
  Search,
  Settings,
  Sparks,
  SunLight,
  ViewGrid,
} from "iconoir-react";
import { useTheme } from "next-themes";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "~/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Kbd } from "~/components/ui/kbd";
import { settingsOptions } from "~/hooks/api/settings";
import { notify } from "~/lib/notify";
import { useTRPC } from "~/trpc/client";
import { GO_TO, isTyping, overlayOpen, SHORTCUTS, type ShortcutScope } from "./registry";

type Panel = "help" | "palette" | "overview" | null;
type ShortcutsApi = { open: (panel: Exclude<Panel, null>) => void };

const ShortcutsContext = createContext<ShortcutsApi>({ open: () => undefined });

/** Opens the shortcut help, the command palette or the overview from anywhere. */
export function useShortcuts(): ShortcutsApi {
  return useContext(ShortcutsContext);
}

/** How long after `g` the second key may come. */
const SEQUENCE_MS = 1200;

/**
 * Global keys (T7.6, DESIGN §9): ⌘K palette, ⌘J overview, `?` help, `/` search, `c` write,
 * `z` undo, `g` + key to go somewhere. Single keys are off while typing, while a dialog is
 * open, and when shortcuts are switched off in Settings.
 */
export function ShortcutsProvider({ children }: { children: ReactNode }) {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const settings = useQuery(settingsOptions(trpc));
  const enabled = settings.data?.shortcutsEnabled ?? true;
  const [panel, setPanel] = useState<Panel>(null);
  const pendingG = useRef<number>(0);

  const go = useCallback((to: string) => void navigate({ to }), [navigate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        const key = e.key.toLowerCase();
        if (key === "k" || key === "j") {
          e.preventDefault();
          setPanel((p) => {
            const want = key === "k" ? "palette" : "overview";
            return p === want ? null : want;
          });
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || !enabled) return;
      if (isTyping(e.target) || overlayOpen()) return;

      if (pendingG.current && Date.now() - pendingG.current < SEQUENCE_MS) {
        pendingG.current = 0;
        const target = GO_TO[e.key as keyof typeof GO_TO];
        if (target) {
          e.preventDefault();
          go(target);
        }
        return;
      }
      switch (e.key) {
        case "g":
          pendingG.current = Date.now();
          return;
        case "?":
          setPanel("help");
          break;
        case "/":
          go("/search");
          break;
        case "c":
          go("/compose");
          break;
        case "z":
          if (!notify.undoLast()) return;
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, go]);

  const api = useMemo<ShortcutsApi>(() => ({ open: (p) => setPanel(p) }), []);
  const close = (open: boolean) => !open && setPanel(null);

  return (
    <ShortcutsContext.Provider value={api}>
      {children}
      <ShortcutHelp open={panel === "help"} onOpenChange={close} />
      <CommandPalette
        open={panel === "palette"}
        onOpenChange={close}
        onGo={(to) => {
          setPanel(null);
          go(to);
        }}
        onPanel={setPanel}
      />
      {panel === "overview" ? <OverviewPalette onClose={() => setPanel(null)} /> : null}
    </ShortcutsContext.Provider>
  );
}

const SCOPES: ShortcutScope[] = [
  "Everywhere",
  "Lists",
  "Inbox and conversations",
  "Writing",
  "Calendar",
];

function ShortcutHelp({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Single keys work when you aren&apos;t typing. You can switch them off in Settings.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-6 sm:grid-cols-2">
          {SCOPES.map((scope) => (
            <section key={scope} aria-label={scope}>
              <h3 className="text-label mb-2">{scope}</h3>
              <dl className="flex flex-col gap-1.5">
                {SHORTCUTS.filter((s) => s.scope === scope).map((s) => (
                  <div key={s.label} className="flex items-center justify-between gap-3">
                    <dt className="text-small">{s.label}</dt>
                    <dd className="flex shrink-0 items-center gap-1">
                      {s.keys.map((k, i) => (
                        <span key={k} className="flex items-center gap-1">
                          {i > 0 ? (
                            <span className="text-meta text-muted-foreground">then</span>
                          ) : null}
                          <Kbd>{k}</Kbd>
                        </span>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const PAGES = [
  { to: "/", label: "Home", Icon: HomeSimple },
  { to: "/inbox", label: "Inbox", Icon: Mail },
  { to: "/calendar", label: "Calendar", Icon: Calendar },
  { to: "/apps", label: "Apps", Icon: ViewGrid },
  { to: "/ai", label: "Assistant", Icon: Sparks },
  { to: "/search", label: "Search", Icon: Search },
  { to: "/history", label: "History", Icon: ClockRotateRight },
  { to: "/requests", label: "Feature requests", Icon: LightBulb },
  { to: "/settings", label: "Settings", Icon: Settings },
] as const;

function CommandPalette({
  open,
  onOpenChange,
  onGo,
  onPanel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onGo: (to: string) => void;
  onPanel: (panel: Panel) => void;
}) {
  const { setTheme } = useTheme();
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Command palette"
      description="Go somewhere or do something"
    >
      <CommandInput placeholder="Type a page or an action…" />
      <CommandList>
        <CommandEmpty>Nothing matches.</CommandEmpty>
        <CommandGroup heading="Do">
          <CommandItem onSelect={() => onGo("/compose")}>
            <EditPencil aria-hidden /> Write an email
          </CommandItem>
          <CommandItem onSelect={() => onGo("/ai")}>
            <Sparks aria-hidden /> Ask the assistant
          </CommandItem>
          <CommandItem onSelect={() => onPanel("overview")}>
            <Mail aria-hidden /> Quick overview
          </CommandItem>
          <CommandItem onSelect={() => onPanel("help")}>
            <KeyCommand aria-hidden /> Keyboard shortcuts
          </CommandItem>
        </CommandGroup>
        <CommandGroup heading="Go to">
          {PAGES.map((p) => (
            <CommandItem key={p.to} value={`Go to ${p.label}`} onSelect={() => onGo(p.to)}>
              <p.Icon aria-hidden /> {p.label}
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Theme">
          {(
            [
              ["light", "Light theme", SunLight],
              ["dark", "Dark theme", HalfMoon],
              ["system", "Match my device", Computer],
            ] as const
          ).map(([value, label, Icon]) => (
            <CommandItem
              key={value}
              onSelect={() => {
                setTheme(value);
                onOpenChange(false);
              }}
            >
              <Icon aria-hidden /> {label}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}

function localDate(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** ⌘J (T7.5c, D26): the dashboard's groups, searched on the server as you type. */
function OverviewPalette({ onClose }: { onClose: () => void }) {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);
  const data = useQuery({
    ...trpc.dashboard.overview.queryOptions({ query }),
    placeholderData: (previous) => previous,
  });
  const time = (iso: string) =>
    new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  const openThread = (threadId: string) => {
    onClose();
    void navigate({ to: "/inbox/$threadId", params: { threadId } });
  };
  const openDay = (iso: string) => {
    onClose();
    void navigate({ to: "/calendar", search: { view: "week", date: localDate(iso) } });
  };
  const o = data.data;
  const empty =
    o &&
    !o.missedMail.length &&
    !o.incoming.length &&
    !o.upcoming.length &&
    !o.missedMeetings.length;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="overflow-hidden p-0" aria-describedby={undefined}>
        <DialogHeader className="sr-only">
          <DialogTitle>Overview</DialogTitle>
        </DialogHeader>
        <Command shouldFilter={false}>
          <CommandInput
            value={text}
            onValueChange={setText}
            placeholder="Search mail and meetings…"
            aria-label="Search mail and meetings"
          />
          <CommandList>
            {data.isPending ? (
              <p className="text-small text-muted-foreground p-4">Loading…</p>
            ) : data.isError ? (
              <p className="text-small text-destructive p-4">
                We couldn&apos;t load your overview. Try again.
              </p>
            ) : empty ? (
              <p className="text-small text-muted-foreground p-4">
                {query ? `Nothing matches “${query}”.` : "Nothing waiting for you."}
              </p>
            ) : null}
            {o?.missedMail.length ? (
              <CommandGroup heading="Missed while you were away">
                {o.missedMail.map((m) => (
                  <CommandItem key={m.id} value={m.id} onSelect={() => openThread(m.threadId)}>
                    <Mail aria-hidden />
                    <span className="min-w-0 flex-1 truncate">
                      {m.subject || "(no subject)"}
                      <span className="text-muted-foreground"> · {m.fromName ?? m.fromEmail}</span>
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
            {o?.incoming.length ? (
              <CommandGroup heading="Incoming mail">
                {o.incoming.map((m) => (
                  <CommandItem key={m.id} value={m.id} onSelect={() => openThread(m.threadId)}>
                    <Mail aria-hidden />
                    <span className="min-w-0 flex-1 truncate">
                      {m.subject || "(no subject)"}
                      <span className="text-muted-foreground"> · {m.fromName ?? m.fromEmail}</span>
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
            {o?.upcoming.length ? (
              <CommandGroup heading="Upcoming meetings">
                {o.upcoming.map((e) => (
                  <CommandItem key={e.id} value={e.id} onSelect={() => openDay(e.startAt)}>
                    <Calendar aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{e.title}</span>
                    <span className="text-meta text-muted-foreground">{time(e.startAt)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
            {o?.missedMeetings.length ? (
              <CommandGroup heading="Missed meetings">
                {o.missedMeetings.map((e) => (
                  <CommandItem key={e.id} value={e.id} onSelect={() => openDay(e.startAt)}>
                    <Calendar aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{e.title}</span>
                    <span className="text-meta text-muted-foreground">{time(e.startAt)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
