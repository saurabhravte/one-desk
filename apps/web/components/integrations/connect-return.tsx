"use client";

import { Link, useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { useFinishConnect } from "~/hooks/api/integrations";
import { replaceUrl } from "~/lib/browser";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import type { Provider } from "./apps";

const NAMES: Record<Provider, string> = {
  gmail: "Gmail",
  google_calendar: "Google Calendar",
  google_meet: "Google Meet",
  google_drive: "Google Drive",
  google_sheets: "Google Sheets",
  google_docs: "Google Docs",
  slack: "Slack",
  github: "GitHub",
  jira: "Jira",
};

/**
 * /app/integrations/return (D75): Corsair's Hub sends everyone back to this one
 * page. It asks the API (signed in) to settle the connection, then continues to the
 * allowlisted address saved when connecting started: a page in the app, or later
 * the mobile app.
 */
export function ConnectReturn() {
  const router = useRouter();
  const finish = useFinishConnect();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // once, even under StrictMode
    started.current = true;
    finish.mutate(undefined, {
      onSuccess: ({ returnTo, provider, status }) => {
        if (provider) {
          const name = NAMES[provider];
          if (status === "connected") notify.success(`${name} connected.`);
          else if (status === "connecting")
            notify.success(`Almost there. ${name} will show as connected in a moment.`);
        }
        const target = new URL(returnTo);
        if (target.origin === window.location.origin) {
          router.history.replace(`${target.pathname}${target.search}${target.hash}`);
        } else {
          replaceUrl(returnTo); // mobile deep link (allowlisted by the API)
        }
      },
    });
  }, [finish, router]);

  if (finish.isError) {
    return (
      <section role="alert" className="mx-auto flex max-w-md flex-col items-start gap-4 px-6 py-16">
        <h1 className="text-h1">We couldn&apos;t finish connecting</h1>
        <p className="text-muted-foreground">
          {errorMessage(
            finish.error,
            "Something went wrong while finishing. Try connecting again.",
          )}
        </p>
        <Button asChild>
          <Link to="/integrations">Back to Connect apps</Link>
        </Button>
      </section>
    );
  }

  return (
    <section
      className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-24 text-center"
      aria-busy="true"
    >
      <Spinner aria-hidden className="size-6" />
      <h1 className="text-h2">Finishing connection…</h1>
      <p className="text-muted-foreground">This takes a second or two.</p>
    </section>
  );
}
