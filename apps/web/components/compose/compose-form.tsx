"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Attachment, EditPencil, SendDiagonal, Trash, WarningTriangle, Xmark } from "iconoir-react";
import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent } from "react";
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
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import {
  toFields,
  useDiscardDraft,
  useRemoveUpload,
  useSendMail,
  useUploadAttachment,
  type ComposeState,
  type Recipient,
} from "~/hooks/api/compose";
import { errorMessage } from "~/lib/error-message";
import { formatBytes } from "~/lib/format";
import { notify } from "~/lib/notify";
import { ATTACHMENTS_MAX_BYTES } from "~/lib/upload";
import { cn } from "~/lib/utils";
import { useTRPC, useTRPCClient } from "~/trpc/client";
import { RecipientField } from "./recipient-field";

/** Save to Gmail drafts this long after the last change. */
export const AUTOSAVE_MS = 2_000;

const TITLES: Record<ComposeState["mode"], string> = {
  new: "New message",
  reply: "Reply",
  replyAll: "Reply all",
  forward: "Forward",
};

type SaveStatus =
  { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "error"; message: string };

/**
 * Writing an email (T3.6, DESIGN §5 Compose): To with chips, Cc/Bcc behind buttons,
 * subject, plain-text body, attachments. Every change is saved to Gmail drafts a moment
 * later. "Preview & send" always shows the whole message first (DESIGN principle 4);
 * Send then goes through the undo window. Used as a page (/app/compose) and inside a
 * conversation for replies and forwards.
 */
export function ComposeForm({
  initial,
  variant,
  onClose,
}: {
  initial: ComposeState;
  variant: "page" | "inline";
  /** After Close, Discard or Send. */
  onClose: () => void;
}) {
  const [state, setState] = useState(initial);
  const [step, setStep] = useState<"edit" | "preview">("edit");
  const [showCc, setShowCc] = useState(initial.cc.length > 0);
  const [showBcc, setShowBcc] = useState(initial.bcc.length > 0);
  const [uploading, setUploading] = useState<{ key: string; name: string }[]>([]);
  const [status, setStatus] = useState<SaveStatus>({ kind: initial.draftId ? "saved" : "idle" });
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const titleId = useId();
  const fileInput = useRef<HTMLInputElement>(null);

  const client = useTRPCClient();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const send = useSendMail();
  const discard = useDiscardDraft();
  const removeUpload = useRemoveUpload();
  const upload = useUploadAttachment();

  // Saving: always the newest form, one save at a time, the draft id carried forward.
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  }, [state]);
  const draftId = useRef(initial.draftId);
  const dirty = useRef(false);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<number | undefined>(undefined);

  const saveNow = useCallback((): Promise<void> => {
    window.clearTimeout(timer.current);
    chain.current = chain.current.then(async () => {
      if (!dirty.current) return;
      dirty.current = false;
      setStatus({ kind: "saving" });
      try {
        const saved = await client.gmail.saveDraft.mutate(
          toFields({ ...latest.current, draftId: draftId.current }),
        );
        draftId.current = saved.draftId;
        setState((s) => ({ ...s, draftId: saved.draftId }));
        setStatus({ kind: "saved" });
        void queryClient.invalidateQueries(trpc.gmail.drafts.pathFilter());
      } catch (error) {
        dirty.current = true;
        setStatus({ kind: "error", message: errorMessage(error, "Couldn't save the draft.") });
      }
    });
    return chain.current;
  }, [client, queryClient, trpc]);

  const update = (patch: Partial<ComposeState>) => {
    setState((s) => ({ ...s, ...patch }));
    setFormError(null);
    dirty.current = true;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void saveNow(), AUTOSAVE_MS);
  };

  // Leaving the page keeps what was typed (the save finishes in the background).
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      if (dirty.current) void saveNow();
    },
    [saveNow],
  );

  const totalBytes = state.attachments.reduce((sum, a) => sum + a.size, 0);
  const recipients = state.to.length + state.cc.length + state.bcc.length;

  const onFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    let room = ATTACHMENTS_MAX_BYTES - totalBytes;
    for (const file of files) {
      if (file.size > room) {
        notify.error(`“${file.name}” won't fit: attachments can add up to 10 MB per email.`);
        continue;
      }
      room -= file.size;
      const key = `${file.name}-${file.size}-${Math.random()}`;
      setUploading((u) => [...u, { key, name: file.name }]);
      try {
        const added = await upload(file);
        update({ attachments: [...latest.current.attachments, added] });
      } catch (error) {
        // uploadAttachment's errors are already in plain words (lib/upload.ts).
        notify.error(error instanceof Error ? error.message : `“${file.name}” didn't upload.`);
      } finally {
        setUploading((u) => u.filter((x) => x.key !== key));
      }
    }
  };

  const preview = () => {
    if (recipients === 0) {
      setFormError("Add at least one person to send this to.");
      return;
    }
    if (uploading.length) {
      setFormError("Wait for the attachments to finish uploading.");
      return;
    }
    setStep("preview");
  };

  const doSend = async () => {
    window.clearTimeout(timer.current);
    await chain.current;
    dirty.current = false;
    send.mutate(toFields({ ...latest.current, draftId: draftId.current }), {
      onSuccess: () => onClose(),
      onError: (error) => {
        setStep("edit");
        setFormError(errorMessage(error, "That didn't send. Check it and try again."));
      },
    });
  };

  const doDiscard = async () => {
    window.clearTimeout(timer.current);
    await chain.current;
    dirty.current = false;
    discard.mutate(
      { draftId: draftId.current, attachmentIds: latest.current.attachments.map((a) => a.id) },
      {
        onSuccess: () => {
          notify.success("Draft discarded.");
          onClose();
        },
        onError: (error) => notify.error(errorMessage(error, "Couldn't discard the draft.")),
      },
    );
  };

  const close = async () => {
    await saveNow();
    onClose();
  };

  const Heading = variant === "page" ? "h1" : "h2";
  return (
    <section
      aria-labelledby={titleId}
      className={cn(
        "flex flex-col gap-4",
        variant === "inline"
          ? "bg-card rounded-xl border p-4"
          : "mx-auto w-full max-w-3xl p-4 sm:p-6",
      )}
      onKeyDown={(e) => {
        if (step === "edit" && e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          preview();
        }
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <Heading id={titleId} className={variant === "page" ? "text-h1" : "text-h3"}>
          {step === "preview" ? "Check before sending" : TITLES[state.mode]}
        </Heading>
        <SaveLine status={status} />
      </div>

      {step === "preview" ? (
        <Preview state={state} />
      ) : (
        <div className="flex flex-col gap-3">
          <RecipientField
            label="To"
            value={state.to}
            onChange={(to: Recipient[]) => update({ to })}
            autoFocus={state.mode === "new" || state.mode === "forward"}
          />
          {showCc ? (
            <RecipientField label="Cc" value={state.cc} onChange={(cc) => update({ cc })} />
          ) : null}
          {showBcc ? (
            <RecipientField label="Bcc" value={state.bcc} onChange={(bcc) => update({ bcc })} />
          ) : null}
          {!showCc || !showBcc ? (
            <div className="-mt-1 flex gap-1">
              {!showCc ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowCc(true)}>
                  Add Cc
                </Button>
              ) : null}
              {!showBcc ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowBcc(true)}>
                  Add Bcc
                </Button>
              ) : null}
            </div>
          ) : null}
          <Input
            aria-label="Subject"
            placeholder="Subject"
            value={state.subject}
            maxLength={998}
            onChange={(e) => update({ subject: e.target.value })}
          />
          <Textarea
            aria-label="Message"
            placeholder="Write your message"
            value={state.body}
            rows={variant === "page" ? 14 : 8}
            onChange={(e) => update({ body: e.target.value })}
            autoFocus={state.mode === "reply" || state.mode === "replyAll"}
            onFocus={(e) => {
              // Replies start above the quoted message.
              if (state.mode === "reply" || state.mode === "replyAll") {
                if (e.currentTarget.selectionStart === e.currentTarget.value.length) {
                  e.currentTarget.setSelectionRange(0, 0);
                }
              }
            }}
            className="text-body min-h-40"
          />

          <div className="flex flex-col gap-2">
            {state.attachments.length || uploading.length ? (
              <ul aria-label="Attachments" className="flex flex-wrap gap-2">
                {state.attachments.map((a) => (
                  <li
                    key={a.id}
                    className="text-small flex items-center gap-2 rounded-lg border py-1.5 pr-1 pl-3"
                  >
                    <Attachment aria-hidden className="text-muted-foreground size-4" />
                    <span className="max-w-48 truncate">{a.filename}</span>
                    <span className="text-muted-foreground">{formatBytes(a.size)}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      aria-label={`Remove ${a.filename}`}
                      onClick={() => {
                        update({ attachments: state.attachments.filter((x) => x.id !== a.id) });
                        removeUpload(a.id);
                      }}
                    >
                      <Xmark aria-hidden />
                    </Button>
                  </li>
                ))}
                {uploading.map((u) => (
                  <li
                    key={u.key}
                    className="text-small text-muted-foreground flex items-center gap-2 rounded-lg border px-3 py-2"
                  >
                    <Spinner className="size-4" />
                    <span className="max-w-48 truncate">Uploading {u.name}…</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {initial.leftOut.length ? (
              <p className="text-small text-muted-foreground flex items-center gap-2">
                <WarningTriangle aria-hidden className="size-4 shrink-0" />
                Not included, over 10 MB in all: {initial.leftOut.join(", ")}
              </p>
            ) : null}
          </div>
        </div>
      )}

      {formError ? (
        <p role="alert" className="text-small text-destructive">
          {formError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
        {step === "preview" ? (
          <>
            <Button type="button" onClick={() => void doSend()} disabled={send.isPending} autoFocus>
              <SendDiagonal aria-hidden /> {send.isPending ? "Sending…" : "Send"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setStep("edit")}>
              <EditPencil aria-hidden /> Back to editing
            </Button>
          </>
        ) : (
          <>
            <Button type="button" onClick={preview}>
              <SendDiagonal aria-hidden /> Preview &amp; send
            </Button>
            <input ref={fileInput} type="file" multiple hidden onChange={(e) => void onFiles(e)} />
            <Button type="button" variant="ghost" onClick={() => fileInput.current?.click()}>
              <Attachment aria-hidden /> Attach files
            </Button>
            <span className="text-meta text-muted-foreground hidden sm:inline">
              {totalBytes ? `${formatBytes(totalBytes)} of 10 MB` : "Up to 10 MB in all"}
            </span>
            <span className="flex-1" />
            <Button type="button" variant="ghost" onClick={() => void close()}>
              Close
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Discard draft"
              onClick={() => setConfirmDiscard(true)}
            >
              <Trash aria-hidden />
            </Button>
          </>
        )}
      </div>

      <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this draft?</AlertDialogTitle>
            <AlertDialogDescription>
              It&apos;s deleted from your Gmail drafts too. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void doDiscard()}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function SaveLine({ status }: { status: SaveStatus }) {
  const text =
    status.kind === "saving"
      ? "Saving…"
      : status.kind === "saved"
        ? "Saved to drafts"
        : status.kind === "error"
          ? status.message
          : "";
  return (
    <p
      role="status"
      className={cn(
        "text-meta",
        status.kind === "error" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {text}
    </p>
  );
}

/** The whole message as it will go (DESIGN principle 4). */
function Preview({ state }: { state: ComposeState }) {
  const list = (people: Recipient[]) =>
    people.map((r) => (r.name ? `${r.name} <${r.email}>` : r.email)).join(", ");
  return (
    <div className="flex flex-col gap-3 rounded-xl border p-4" aria-label="Message preview">
      <dl className="text-small grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">To</dt>
        <dd className="wrap-break-word">{list(state.to) || "—"}</dd>
        {state.cc.length ? (
          <>
            <dt className="text-muted-foreground">Cc</dt>
            <dd className="wrap-break-word">{list(state.cc)}</dd>
          </>
        ) : null}
        {state.bcc.length ? (
          <>
            <dt className="text-muted-foreground">Bcc</dt>
            <dd className="wrap-break-word">{list(state.bcc)}</dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">Subject</dt>
        <dd className="wrap-break-word">{state.subject || "(no subject)"}</dd>
      </dl>
      {!state.subject.trim() ? (
        <p role="note" className="text-small text-muted-foreground flex items-center gap-2">
          <WarningTriangle aria-hidden className="size-4" /> This email has no subject.
        </p>
      ) : null}
      <div className="text-body max-h-96 overflow-y-auto border-t pt-3 wrap-break-word whitespace-pre-wrap">
        {state.body || "(no text)"}
      </div>
      {state.attachments.length ? (
        <ul aria-label="Attachments to send" className="flex flex-wrap gap-2">
          {state.attachments.map((a) => (
            <li
              key={a.id}
              className="text-small flex items-center gap-2 rounded-lg border px-3 py-1.5"
            >
              <Attachment aria-hidden className="text-muted-foreground size-4" />
              <span className="max-w-48 truncate">{a.filename}</span>
              <span className="text-muted-foreground">{formatBytes(a.size)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
