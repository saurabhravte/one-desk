"use client";

import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check, Lock } from "iconoir-react";
import { useId, useState } from "react";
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
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import {
  aiProvidersOptions,
  useCheckAiKey,
  useRemoveAiKey,
  useSaveAiKey,
  useSetAiModel,
  type AiProviderInfo,
  type AiStatus,
} from "~/hooks/api/ai";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { useTRPC } from "~/trpc/client";

/**
 * /app/settings/ai-key (T5.3, DESIGN §5.1 reference A): add, check, save, choose the
 * model for and remove your own OpenAI, Gemini or Claude key. Every provider name,
 * prefix, console link and model comes from `ai.providers`. The key itself never comes
 * back from the server: a saved key shows its last four characters only.
 */
export function AiKeyPage() {
  const trpc = useTRPC();
  const { data } = useSuspenseQuery(aiProvidersOptions(trpc));
  const first = data.providers.find((p) => p.key) ?? data.providers[0];
  const [tab, setTab] = useState(first?.id ?? "openai");

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-2xl flex-col gap-6 px-4 pt-2 pb-10 sm:px-6">
      <title>Your AI key · OneDesk</title>
      <header className="flex flex-col gap-2">
        <h1 className="text-h1">Your AI key</h1>
        <p className="text-muted-foreground">
          OneDesk comes with a few AI models for suggestions and the chat. To use other models, add
          your own OpenAI, Gemini or Claude key: OneDesk uses it instead, with no daily chat limit.
        </p>
        <StatusLine status={data.status} providers={data.providers} />
      </header>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="gap-6">
        <TabsList className="grid h-auto w-full grid-cols-1 gap-1 rounded-xl border p-1 sm:grid-cols-3">
          {data.providers.map((p) => (
            <TabsTrigger
              key={p.id}
              value={p.id}
              className="data-[state=active]:bg-primary/15 data-[state=active]:text-foreground dark:data-[state=active]:bg-primary/25 h-9 px-3"
            >
              {p.locked ? <Lock aria-hidden /> : null}
              {p.displayName}
              {p.key ? <Check aria-hidden className="text-primary" /> : null}
            </TabsTrigger>
          ))}
        </TabsList>
        {data.providers.map((p) => (
          <TabsContent key={p.id} value={p.id} className="flex flex-col gap-6">
            {p.locked ? <ProLock provider={p} /> : <ProviderPanel provider={p} />}
          </TabsContent>
        ))}
      </Tabs>

      <p className="text-meta text-muted-foreground border-t pt-4">
        We recommend removing your key here once you are done, and disabling it with your provider
        too. That is the best practice for any API key: make a new one when you next need it.
      </p>
    </div>
  );
}

/** Which AI OneDesk uses right now, in a sentence. */
function StatusLine({ status, providers }: { status: AiStatus; providers: AiProviderInfo[] }) {
  const name = providers.find((p) => p.id === status.provider)?.displayName;
  let text: string;
  if (status.source === "own") text = `OneDesk is using your ${name} key (${status.model}).`;
  else if (status.source === "app" && status.chat)
    text = `OneDesk is using its built-in AI: ${status.chat.used} of ${status.chat.limit} chats used today.`;
  else if (status.reason === "not_configured")
    text = "OneDesk's built-in AI isn't set up on this server. Add your own key to use AI.";
  else text = "Add your own key, or upgrade to Pro, to use the assistant.";
  return (
    <p className="text-label" aria-live="polite">
      {text}
    </p>
  );
}

function ProLock({ provider }: { provider: AiProviderInfo }) {
  return (
    <div className="bg-card flex flex-col items-start gap-3 rounded-xl border p-5">
      <p className="text-label flex items-center gap-2">
        <Lock aria-hidden />
        Available on Pro
      </p>
      <p className="text-muted-foreground">
        {provider.displayName} keys come with OneDesk Pro. On Free, you can use your own OpenAI key.
      </p>
      <Button asChild size="sm">
        <Link to="/settings/billing">Upgrade</Link>
      </Button>
    </div>
  );
}

function ProviderPanel({ provider }: { provider: AiProviderInfo }) {
  return (
    <>
      {provider.key ? <SavedKey provider={provider} key_={provider.key} /> : null}
      <KeyForm provider={provider} replacing={provider.key !== null} />
    </>
  );
}

function SavedKey({
  provider,
  key_,
}: {
  provider: AiProviderInfo;
  key_: NonNullable<AiProviderInfo["key"]>;
}) {
  const remove = useRemoveAiKey();
  const setModel = useSetAiModel();
  const [confirm, setConfirm] = useState(false);
  const headingId = useId();
  const added = new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(key_.createdAt));

  const doRemove = () => {
    setConfirm(false);
    remove.mutate(provider.id, {
      onSuccess: () => notify.success(`${provider.displayName} key removed.`),
      onError: (error) =>
        notify.error(errorMessage(error, "We couldn't remove your key. Try again.")),
    });
  };

  const chooseModel = (model: string) =>
    setModel.mutate(
      { provider: provider.id, model },
      {
        onError: (error) =>
          notify.error(errorMessage(error, "We couldn't change the model. Try again.")),
      },
    );

  return (
    <section
      aria-labelledby={headingId}
      className="bg-card flex flex-col gap-4 rounded-xl border p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id={headingId} className="text-h3">
            Your {provider.displayName} key
          </h2>
          <p className="font-mono tracking-wider" aria-label={`Key ending ${key_.last4}`}>
            •••• {key_.last4}
          </p>
          <p className="text-meta text-muted-foreground">Added {added}</p>
        </div>
        <Button
          variant="destructive"
          size="sm"
          disabled={remove.isPending}
          onClick={() => setConfirm(true)}
        >
          Remove key
        </Button>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-label mb-2">Model</legend>
        <RadioGroup
          value={key_.model}
          onValueChange={chooseModel}
          disabled={setModel.isPending}
          className="gap-2"
        >
          {provider.models.map((m) => (
            <div key={m.id} className="flex items-center gap-3">
              <RadioGroupItem id={`${provider.id}-${m.id}`} value={m.id} />
              <Label htmlFor={`${provider.id}-${m.id}`} className="font-normal">
                {m.label}
                <span className="text-muted-foreground">
                  {m.tier === "standard" ? "· quick and cheaper" : "· stronger, costs more"}
                </span>
              </Label>
            </div>
          ))}
        </RadioGroup>
      </fieldset>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove your {provider.displayName} key?</AlertDialogTitle>
            <AlertDialogDescription>
              OneDesk deletes it straight away and stops using it. To stop it working anywhere, also
              disable it with {provider.displayName}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={doRemove}>Remove key</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function KeyForm({ provider, replacing }: { provider: AiProviderInfo; replacing: boolean }) {
  const check = useCheckAiKey();
  const save = useSaveAiKey();
  const [key, setKey] = useState("");
  /** The exact text that passed Check; Save stays off until the input matches it. */
  const [checked, setChecked] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const inputId = useId();
  const helpId = useId();
  const problemId = useId();
  const trimmed = key.trim();
  const passed = checked !== null && checked === trimmed;
  const busy = check.isPending || save.isPending;
  const consoleHost = new URL(provider.consoleUrl).host;

  const doCheck = () => {
    setProblem(null);
    check.mutate(
      { provider: provider.id, key: trimmed },
      {
        onSuccess: () => setChecked(trimmed),
        onError: (error) => {
          setChecked(null);
          setProblem(errorMessage(error, "We couldn't check that key. Try again."));
        },
      },
    );
  };

  const doSave = () => {
    save.mutate(
      { provider: provider.id, key: trimmed },
      {
        onSuccess: (info) => {
          setKey("");
          setChecked(null);
          notify.success(`${provider.displayName} key saved (•••• ${info.last4}).`);
        },
        onError: (error) =>
          setProblem(errorMessage(error, "We couldn't save that key. Try again.")),
      },
    );
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (passed) doSave();
        else if (trimmed) doCheck();
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={inputId}>{replacing ? "Replace with a new key" : "API key"}</Label>
        <div className="flex gap-2">
          <Input
            id={inputId}
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="Paste your key"
            value={key}
            aria-describedby={problem ? `${problemId} ${helpId}` : helpId}
            aria-invalid={problem ? true : undefined}
            onChange={(e) => {
              setKey(e.target.value);
              setProblem(null);
            }}
            className="h-10 flex-1 rounded-lg font-mono placeholder:font-sans"
          />
          <Button
            type="button"
            variant="ghost"
            className={passed ? "text-success h-10 border disabled:opacity-100" : "h-10 border"}
            disabled={!trimmed || busy || passed}
            onClick={doCheck}
          >
            {passed ? (
              <>
                <Check aria-hidden /> Key works
              </>
            ) : check.isPending ? (
              "Checking…"
            ) : (
              "Check key"
            )}
          </Button>
        </div>
        {problem ? (
          <p id={problemId} role="alert" className="text-small text-destructive">
            {problem}
          </p>
        ) : null}
        <p id={helpId} className="text-meta text-muted-foreground">
          From{" "}
          <a
            href={provider.consoleUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-foreground underline"
          >
            {consoleHost}
          </a>
          . Starts with {provider.keyPrefix}
        </p>
      </div>

      <p className="text-small text-muted-foreground">
        Your key is stored encrypted. You pay your provider for what you use.
      </p>
      <div>
        <Button type="submit" disabled={!passed || busy}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
