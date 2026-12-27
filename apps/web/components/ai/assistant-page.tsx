"use client";

import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Plus, SendDiagonal, SidebarCollapse, SidebarExpand, Sparks, Trash } from "iconoir-react";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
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
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "~/components/ui/sheet";
import { Skeleton } from "~/components/ui/skeleton";
import { Textarea } from "~/components/ui/textarea";
import {
  aiProvidersOptions,
  useDeleteSession,
  useSendMessage,
  useSession,
  type AgentMessage,
  type AiStatus,
} from "~/hooks/api/ai";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { cn } from "~/lib/utils";
import { useTRPC } from "~/trpc/client";
import { ActionCard } from "./action-card";
import { HistoryPanel } from "./history-panel";

/** Longest message (matches the server). */
const MAX_CHARS = 4_000;

export const SUGGESTIONS = [
  "What needs my attention today?",
  "Summarise my unread mail",
  "What's on my calendar tomorrow?",
  "Invite Sam to a 30-minute call tomorrow at 10 and email him the agenda",
];

/**
 * /app/ai (T5.7, DESIGN §5 Assistant): the conversation in the middle, previews with
 * Approve / Edit / Cancel, and the History panel on the right (a sheet on phones).
 */
export function AssistantPage({ sessionId }: { sessionId: string | null }) {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const status = useQuery(aiProvidersOptions(trpc));
  const session = useSession(sessionId);
  /** The reply as it is being written (T8.6). */
  const [live, setLive] = useState<string | null>(null);
  const send = useSendMessage(setLive);
  const remove = useDeleteSession();
  const [panelOpen, setPanelOpen] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [draft, setDraft] = useState("");
  /** Shown at once while the server answers. */
  const [sending, setSending] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const messages = session.data?.messages ?? [];
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages.length, sending, live]);

  const submit = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || send.isPending) return;
    setSending(trimmed);
    setDraft("");
    send.mutate(
      { ...(sessionId ? { sessionId } : {}), text: trimmed },
      {
        onSuccess: (out) => {
          if (out.sessionId !== sessionId) {
            void navigate({ to: "/ai", search: { session: out.sessionId } });
          }
        },
        onError: (error) => {
          setDraft(trimmed);
          notify.error(errorMessage(error, "The assistant didn't answer. Try again."));
        },
        onSettled: () => setSending(null),
      },
    );
  };

  const deleteConversation = () => {
    if (!sessionId) return;
    setConfirmDelete(false);
    remove.mutate(sessionId, {
      onSuccess: () => {
        notify.success("Conversation deleted.");
        void navigate({ to: "/ai", search: { session: undefined } });
      },
      onError: (error) => notify.error(errorMessage(error, "We couldn't delete it. Try again.")),
    });
  };

  const ai = status.data?.status;

  return (
    <div className="flex h-full min-h-0 w-full">
      <title>Assistant · OneDesk</title>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-2 px-4 pt-2 pb-3 sm:px-6">
          <h1 className="text-h1 flex-1">Assistant</h1>
          {sessionId ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Delete this conversation"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash aria-hidden />
            </Button>
          ) : null}
          <Button asChild variant="outline" size="sm">
            <Link to="/ai" search={{ session: undefined }}>
              <Plus aria-hidden /> New conversation
            </Link>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="hidden lg:inline-flex"
            aria-label={panelOpen ? "Hide history" : "Show history"}
            aria-expanded={panelOpen}
            onClick={() => setPanelOpen((o) => !o)}
          >
            {panelOpen ? <SidebarCollapse aria-hidden /> : <SidebarExpand aria-hidden />}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="lg:hidden"
            onClick={() => setSheetOpen(true)}
          >
            History
          </Button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-6">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 pb-6">
            {status.isPending ? (
              <Skeleton className="h-24 w-full" />
            ) : ai && !ai.available ? (
              <NoAi status={ai} />
            ) : null}

            {sessionId && session.isPending ? (
              <Skeleton className="h-40 w-full" />
            ) : sessionId && session.isError ? (
              <p role="alert" className="text-muted-foreground">
                {errorMessage(session.error, "This conversation didn't load.")}
              </p>
            ) : messages.length === 0 && !sending ? (
              <Welcome disabled={ai?.available === false} onPick={submit} />
            ) : (
              <ol
                role="log"
                aria-live="polite"
                aria-label="Conversation"
                className="flex flex-col gap-4"
              >
                {messages.map((m) => (
                  <MessageItem key={m.id} message={m} sessionId={sessionId!} />
                ))}
                {sending ? (
                  <>
                    <Bubble role="user">{sending}</Bubble>
                    {live ? (
                      <Bubble role="assistant">
                        {live}
                        <span className="sr-only"> (still writing)</span>
                      </Bubble>
                    ) : (
                      <li className="text-small text-muted-foreground flex items-center gap-2">
                        <Sparks
                          aria-hidden
                          className="text-highlight animate-pulse motion-reduce:animate-none"
                        />
                        Thinking…
                      </li>
                    )}
                  </>
                ) : null}
              </ol>
            )}
            <div ref={endRef} />
          </div>
        </div>

        <Composer
          value={draft}
          onChange={setDraft}
          onSubmit={submit}
          busy={send.isPending}
          disabled={ai?.available === false}
        />
      </div>

      {panelOpen ? (
        <aside
          aria-label="Assistant history"
          className="hidden w-80 shrink-0 overflow-y-auto border-l px-4 py-4 lg:block"
        >
          <HistoryPanel current={sessionId} />
        </aside>
      ) : null}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="right" className="w-80 overflow-y-auto px-4">
          <SheetHeader className="px-0">
            <SheetTitle>History</SheetTitle>
          </SheetHeader>
          <HistoryPanel current={sessionId} onOpen={() => setSheetOpen(false)} />
        </SheetContent>
      </Sheet>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              Its messages are deleted, and anything still waiting for your approval is cancelled.
              What was already sent or added stays, and stays in History.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={deleteConversation}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function NoAi({ status }: { status: AiStatus }) {
  return (
    <div className="bg-card flex flex-col items-start gap-3 rounded-xl border p-5">
      <h2 className="text-h3">The assistant needs an AI key</h2>
      <p className="text-muted-foreground">
        {status.reason === "not_configured"
          ? "OneDesk's built-in AI isn't set up on this server. Add your own OpenAI key to use the assistant."
          : "Add your own OpenAI key (it's free to add, you pay OpenAI for what you use), or upgrade to Pro to use OneDesk's built-in AI."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm">
          <Link to="/settings/ai-key">Add your AI key</Link>
        </Button>
        {status.plan === "free" ? (
          <Button asChild size="sm" variant="outline">
            <Link to="/settings/billing">See Pro</Link>
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function Welcome({ onPick, disabled }: { onPick: (text: string) => void; disabled: boolean }) {
  return (
    <section aria-labelledby="welcome" className="flex flex-col gap-4 py-6">
      <div className="flex flex-col gap-1">
        <h2 id="welcome" className="text-h3 flex items-center gap-2">
          <Sparks aria-hidden className="text-highlight" /> Ask in plain words
        </h2>
        <p className="text-muted-foreground">
          The assistant reads your mail and calendar to help. It never sends or books anything on
          its own: you see a preview and approve it first.
        </p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {SUGGESTIONS.map((s) => (
          <li key={s}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick(s)}
              className="text-small hover:bg-accent focus-visible:ring-ring/50 w-full rounded-xl border p-3 text-left outline-none focus-visible:ring-[3px] disabled:opacity-50"
            >
              {s}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Bubble({ role, children }: { role: "user" | "assistant"; children: React.ReactNode }) {
  return (
    <li className={cn("flex", role === "user" ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-4 py-2.5 whitespace-pre-wrap",
          role === "user" ? "bg-primary/12 rounded-br-md" : "bg-muted/60 rounded-bl-md",
        )}
      >
        <span className="sr-only">{role === "user" ? "You: " : "Assistant: "}</span>
        {children}
      </div>
    </li>
  );
}

function MessageItem({ message, sessionId }: { message: AgentMessage; sessionId: string }) {
  if (message.role === "action" && message.action) {
    return (
      <li>
        <ActionCard message={message} sessionId={sessionId} />
      </li>
    );
  }
  return <Bubble role={message.role === "user" ? "user" : "assistant"}>{message.content}</Bubble>;
}

function Composer({
  value,
  onChange,
  onSubmit,
  busy,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (text: string) => void;
  busy: boolean;
  disabled: boolean;
}) {
  const id = useId();
  const counterId = useId();
  const tooLong = value.length > MAX_CHARS;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!tooLong) onSubmit(value);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!tooLong) onSubmit(value);
    }
  };
  return (
    <form
      onSubmit={submit}
      className="bg-background sticky bottom-0 z-10 border-t px-4 py-3 sm:px-6"
    >
      <div className="mx-auto flex w-full max-w-3xl items-end gap-2">
        <label htmlFor={id} className="sr-only">
          Message the assistant
        </label>
        <Textarea
          id={id}
          rows={2}
          value={value}
          disabled={disabled}
          placeholder={disabled ? "Add an AI key to start" : "Ask the assistant…"}
          aria-describedby={value.length > MAX_CHARS - 500 ? counterId : undefined}
          aria-invalid={tooLong || undefined}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          className="max-h-48 min-h-11 flex-1 resize-none"
        />
        <Button
          type="submit"
          size="icon"
          aria-label="Send"
          disabled={disabled || busy || !value.trim() || tooLong}
        >
          <SendDiagonal aria-hidden />
        </Button>
      </div>
      {value.length > MAX_CHARS - 500 ? (
        <p
          id={counterId}
          className={cn(
            "text-meta mx-auto mt-1 max-w-3xl",
            tooLong ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {value.length.toLocaleString()} / {MAX_CHARS.toLocaleString()} characters
        </p>
      ) : (
        <p className="text-meta text-muted-foreground mx-auto mt-1 max-w-3xl">
          Enter to send, Shift+Enter for a new line. Nothing is sent or booked until you approve it.
        </p>
      )}
    </form>
  );
}
