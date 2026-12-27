"use client";

import { useQuery } from "@tanstack/react-query";
import { Plus, Xmark } from "iconoir-react";
import { useId, useState, type FormEvent } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet";
import { Textarea } from "~/components/ui/textarea";
import { APP_STALE_MS, useCreateDoc } from "~/hooks/api/apps";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { useTRPC } from "~/trpc/client";
import { AppFrame, ConfirmDialog, OpenLink, QueryView, SearchBox, when } from "./shared";

/** /app/apps/docs (T6.3): find and read documents, and create a new one after confirming. */
export function DocsPage() {
  const [creating, setCreating] = useState(false);
  return (
    <AppFrame
      provider="google_docs"
      actions={
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden /> New document
        </Button>
      }
    >
      <DocsBody />
      <NewDocSheet open={creating} onOpenChange={setCreating} />
    </AppFrame>
  );
}

function DocsBody() {
  const trpc = useTRPC();
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const docs = useQuery({
    ...trpc.docs.list.queryOptions(query ? { query } : {}),
    staleTime: APP_STALE_MS,
  });

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <section aria-label="Documents" className="flex flex-col gap-4">
        <SearchBox label="Search documents" placeholder="Search documents" onSearch={setQuery} />
        <QueryView
          query={docs}
          isEmpty={(d) => d.items.length === 0}
          empty={query ? `No documents match “${query}”.` : "You don't have any documents yet."}
        >
          {(data) => (
            <ul className="bg-card divide-y rounded-xl border">
              {data.items.map((doc) => (
                <li key={doc.id}>
                  <button
                    type="button"
                    aria-current={openId === doc.id ? "true" : undefined}
                    onClick={() => setOpenId(doc.id)}
                    className="hover:bg-muted/60 aria-[current=true]:bg-muted flex w-full flex-col items-start gap-0.5 px-4 py-3 text-left"
                  >
                    <span className="text-label">{doc.name}</span>
                    {doc.modifiedAt ? (
                      <span className="text-meta text-muted-foreground">
                        Changed {when(doc.modifiedAt)}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      </section>
      {openId ? <DocReader documentId={openId} onClose={() => setOpenId(null)} /> : null}
    </div>
  );
}

function DocReader({ documentId, onClose }: { documentId: string; onClose: () => void }) {
  const trpc = useTRPC();
  const doc = useQuery({
    ...trpc.docs.read.queryOptions({ documentId }),
    staleTime: APP_STALE_MS,
  });
  return (
    <section
      aria-label="Document"
      className="bg-card flex min-w-0 flex-col gap-3 rounded-xl border p-5"
    >
      <QueryView query={doc} isEmpty={() => false} empty={null}>
        {(d) => (
          <>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-h3 break-words">{d.title}</h2>
                <p className="text-meta text-muted-foreground">
                  {d.wordCount} words · <OpenLink href={d.url}>Open in Google Docs</OpenLink>
                </p>
              </div>
              <Button variant="ghost" size="icon" aria-label="Close document" onClick={onClose}>
                <Xmark aria-hidden />
              </Button>
            </div>
            <div className="text-small max-h-[60vh] overflow-y-auto whitespace-pre-wrap">
              {d.text || "This document is empty."}
            </div>
            {d.truncated ? (
              <p className="text-meta text-muted-foreground">
                This is a long document; open it in Google Docs to read the rest.
              </p>
            ) : null}
          </>
        )}
      </QueryView>
    </section>
  );
}

function NewDocSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const id = useId();
  const create = useCreateDoc();
  const [title, setTitle] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [confirming, setConfirming] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return notify.error("Give the document a title.");
    setConfirming(true);
  };
  const go = () => {
    setConfirming(false);
    create.mutate(
      { title: title.trim(), markdown },
      {
        onSuccess: () => {
          notify.success(`Created “${title.trim()}”. It's at the top of your documents.`);
          setTitle("");
          setMarkdown("");
          onOpenChange(false);
        },
        onError: (error) =>
          notify.error(errorMessage(error, "We couldn't create that document. Try again.")),
      },
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col gap-0 sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="text-h2">New document</SheetTitle>
          <SheetDescription>
            It&apos;s created in your Google Docs. You can use simple formatting like # headings and
            - lists.
          </SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-title`}>Title</Label>
            <Input id={`${id}-title`} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-text`}>Text</Label>
            <Textarea
              id={`${id}-text`}
              rows={12}
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
            />
          </div>
          <Button type="submit" className="self-start" disabled={create.isPending}>
            {create.isPending ? "Creating…" : "Create document…"}
          </Button>
        </form>
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={`Create “${title.trim()}” in Google Docs?`}
          description="A new document is added to your Google Drive straight away."
          confirmLabel="Create document"
          onConfirm={go}
        />
      </SheetContent>
    </Sheet>
  );
}
