"use client";

import { ArrowRight, Check } from "iconoir-react";
import { useState } from "react";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet";
import { Spinner } from "~/components/ui/spinner";
import {
  useConnectApp,
  type ConnectableProvider,
  type IntegrationApp,
} from "~/hooks/api/integrations";
import { errorMessage } from "~/lib/error-message";
import { APP_INFO } from "./apps";

type Props = {
  app: IntegrationApp & { provider: ConnectableProvider };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where to land after connecting; defaults to this page. */
  returnTo?: string;
};

const STEPS = 3;

/**
 * The step-by-step guide (PRD FR-I2, DESIGN §5 "Step 1 of 3" in a sheet), written
 * for someone who has never connected an app: what OneDesk will do, what Google
 * will ask, and what happens after.
 */
export function ConnectSheet({ app, open, onOpenChange, returnTo }: Props) {
  const [step, setStep] = useState(1);
  const connect = useConnectApp();
  const reconnecting = app.status === "needs_reconnect";
  const info = APP_INFO[app.provider];

  const change = (next: boolean) => {
    if (!next) {
      setStep(1);
      connect.reset();
    }
    onOpenChange(next);
  };

  return (
    <Sheet open={open} onOpenChange={change}>
      <SheetContent className="flex flex-col gap-0 sm:max-w-md">
        <SheetHeader>
          <p className="text-meta text-muted-foreground" aria-live="polite">
            Step {step} of {STEPS}
          </p>
          <SheetTitle className="text-h2">
            {reconnecting ? `Reconnect ${app.name}` : `Connect ${app.name}`}
          </SheetTitle>
          <SheetDescription>{info.blurb}</SheetDescription>
        </SheetHeader>

        <ol className="flex gap-1.5 px-4" aria-hidden>
          {Array.from({ length: STEPS }, (_, i) => (
            <li
              key={i}
              className={`h-1 flex-1 rounded-full ${i < step ? "bg-primary" : "bg-muted"}`}
            />
          ))}
        </ol>

        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
          {step === 1 ? (
            <>
              <h3 className="text-h3">What OneDesk will do</h3>
              <ul className="flex flex-col gap-2">
                {info.will.map((line) => (
                  <li key={line} className="flex gap-2">
                    <Check aria-hidden className="text-success mt-0.5 size-4 shrink-0" />
                    {line}
                  </li>
                ))}
              </ul>
              <p className="text-muted-foreground">
                Nothing is sent, changed or deleted without you saying so. You can disconnect at any
                time.
              </p>
            </>
          ) : null}
          {step === 2 ? (
            <>
              <h3 className="text-h3">Allow access at {info.vendor}</h3>
              <p>
                We&apos;ll open a page from {info.vendor}. Choose the account you use for{" "}
                {info.accountFor}, then press <strong>Allow</strong>.
              </p>
              <p className="text-muted-foreground">
                The page is run by Corsair, the service OneDesk uses to connect apps safely. Your
                password stays with {info.vendor}; OneDesk never sees it.
              </p>
            </>
          ) : null}
          {step === 3 ? (
            <>
              <h3 className="text-h3">Come back to OneDesk</h3>
              <p>
                When you&apos;re done, {info.vendor} sends you straight back here and {app.name}{" "}
                shows <strong>Connected</strong>. It can take a few seconds.
              </p>
              <p className="text-muted-foreground">
                Changed your mind on {info.vendor}&apos;s page? Just close it or press Cancel.
                Nothing is connected until you allow it.
              </p>
            </>
          ) : null}
          {connect.isError ? (
            <Alert variant="destructive" role="alert">
              <AlertDescription>
                {errorMessage(
                  connect.error,
                  `We couldn't start connecting ${app.name}. Try again.`,
                )}
              </AlertDescription>
            </Alert>
          ) : null}
        </div>

        <SheetFooter className="flex-row justify-between gap-2 border-t">
          <Button
            variant="ghost"
            onClick={() => (step === 1 ? change(false) : setStep(step - 1))}
            disabled={connect.isPending}
          >
            {step === 1 ? "Cancel" : "Back"}
          </Button>
          {step < STEPS ? (
            <Button onClick={() => setStep(step + 1)}>Next</Button>
          ) : (
            <Button
              disabled={connect.isPending || connect.isSuccess}
              onClick={() =>
                connect.mutate({ provider: app.provider, ...(returnTo ? { returnTo } : {}) })
              }
            >
              {connect.isPending || connect.isSuccess ? (
                <Spinner aria-hidden />
              ) : (
                <ArrowRight aria-hidden />
              )}
              {connect.isPending || connect.isSuccess
                ? `Opening ${info.vendor}…`
                : `Continue to ${info.vendor}`}
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
