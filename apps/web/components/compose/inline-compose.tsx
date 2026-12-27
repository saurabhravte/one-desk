"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { useComposeContext, type ComposeState } from "~/hooks/api/compose";
import { errorMessage } from "~/lib/error-message";
import { ComposeForm } from "./compose-form";

export type ReplyMode = "reply" | "replyAll" | "forward";

/**
 * Reply / reply all / forward under the conversation (DESIGN §5: the message being
 * answered stays in view). Loads the form once: forwarding copies attachments.
 */
export function InlineCompose({
  mode,
  messageId,
  onClose,
}: {
  mode: ReplyMode;
  messageId: string;
  onClose: () => void;
}) {
  const context = useComposeContext();
  const [state, setState] = useState<ComposeState | null>(null);
  const [error, setError] = useState<unknown>(null);
  const started = useRef(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    context.mutate({ mode, messageId }, { onSuccess: setState, onError: setError });
  }, [context, mode, messageId]);

  useEffect(() => {
    box.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [state]);

  return (
    <div ref={box}>
      {error ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border p-4">
          <p>{errorMessage(error, "That didn't open. Try again.")}</p>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      ) : state ? (
        <ComposeForm initial={state} variant="inline" onClose={onClose} />
      ) : (
        <div
          aria-busy="true"
          aria-label="Opening the reply"
          className="flex flex-col gap-3 rounded-xl border p-4"
        >
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}
    </div>
  );
}
