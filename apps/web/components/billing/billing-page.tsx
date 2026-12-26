"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, InfoCircle } from "iconoir-react";
import { useState } from "react";
import { ConfirmDialog, ListSkeleton, Problem } from "~/components/apps/shared";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Progress } from "~/components/ui/progress";
import {
  ACTIVATING_POLL_MS,
  useCancelPro,
  useConfirmCheckout,
  useStartCheckout,
  type BillingOverview,
} from "~/hooks/api/billing";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { loadCheckout } from "~/lib/razorpay";
import { cn } from "~/lib/utils";
import { useTRPC } from "~/trpc/client";

/** Stop waiting for the webhook after this long and say so. */
const ACTIVATING_MAX_MS = 2 * 60_000;

function brandColor(): string | null {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim();
  return /^#[0-9a-f]{3,8}$/i.test(value) ? value : null;
}

function money(amount: number, currency: string): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    maximumFractionDigits: amount % 100 === 0 ? 0 : 2,
  }).format(amount / 100);
}

function day(iso: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(iso));
}

/**
 * /app/settings/billing (T7.5b, D22): your plan, today's use, Upgrade through Razorpay
 * Checkout, Cancel Pro, and past payments. The plan changes only after Razorpay confirms
 * (webhook); meanwhile the page says "activating" and checks again every few seconds.
 */
export function BillingPage() {
  const trpc = useTRPC();
  const [activatingSince, setActivatingSince] = useState<number | null>(null);
  const overview = useQuery({
    ...trpc.billing.overview.queryOptions(),
    refetchInterval: (q) =>
      activatingSince !== null &&
        q.state.data?.plan !== "pro" &&
        q.state.dataUpdatedAt - activatingSince < ACTIVATING_MAX_MS
        ? ACTIVATING_POLL_MS
        : false,
  });
  const activating = activatingSince !== null && overview.data?.plan !== "pro";
  // Measured by the last answer's time (each poll updates it), not the clock in render.
  const waitedTooLong = activating && overview.dataUpdatedAt - activatingSince > ACTIVATING_MAX_MS;

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-6 px-4 pb-10 sm:px-6">
      <title>Plan and billing · OneDesk</title>
      <header className="flex flex-col gap-1 pt-2">
        <h1 className="text-h1">Plan and billing</h1>
        <p className="text-muted-foreground">Your plan, what you used today, and your payments.</p>
      </header>
      {overview.isPending ? (
        <ListSkeleton />
      ) : overview.isError ? (
        <Problem message={errorMessage(overview.error)} onRetry={() => void overview.refetch()} />
      ) : (
        <>
          {!overview.data.configured ? (
            <Alert>
              <InfoCircle aria-hidden />
              <AlertTitle>Upgrading isn&apos;t set up yet</AlertTitle>
              <AlertDescription>
                This OneDesk server doesn&apos;t have its payment keys yet. Whoever runs it can add
                them (see the setup guide, &ldquo;Razorpay&rdquo;).
              </AlertDescription>
            </Alert>
          ) : null}
          {activating ? (
            <Alert role="status">
              <InfoCircle aria-hidden />
              <AlertTitle>
                {waitedTooLong ? "Still waiting for Razorpay" : "Activating Pro…"}
              </AlertTitle>
              <AlertDescription>
                {waitedTooLong
                  ? "Your payment went through, but Razorpay hasn't confirmed it yet. Pro turns on by itself as soon as it does; you can leave this page."
                  : "Your payment went through. Pro turns on as soon as Razorpay confirms it, usually within a minute."}
              </AlertDescription>
            </Alert>
          ) : null}
          <Plans data={overview.data} onActivating={() => setActivatingSince(Date.now())} />
          <Usage data={overview.data} />
          <Payments data={overview.data} />
        </>
      )}
    </div>
  );
}

function Plans({ data, onActivating }: { data: BillingOverview; onActivating: () => void }) {
  const start = useStartCheckout();
  const confirm = useConfirmCheckout();
  const cancel = useCancelPro();
  const [cancelling, setCancelling] = useState(false);
  const pro = data.plans.find((p) => p.plan === "pro");
  const sub = data.subscription;

  const upgrade = async () => {
    try {
      const checkout = await start.mutateAsync();
      const Razorpay = await loadCheckout();
      new Razorpay({
        key: checkout.keyId,
        subscription_id: checkout.subscriptionId,
        name: checkout.name,
        description: checkout.description,
        prefill: checkout.prefill,
        // Checkout needs a colour value, so read the brand token (no hard-coded colours).
        ...(brandColor() ? { theme: { color: brandColor()! } } : {}),
        handler: (response) =>
          confirm.mutate(
            {
              paymentId: response.razorpay_payment_id,
              subscriptionId: checkout.subscriptionId,
              signature: response.razorpay_signature,
            },
            {
              onSuccess: () => onActivating(),
              onError: (error) => notify.error(errorMessage(error)),
            },
          ),
        modal: { ondismiss: () => notify.success("Upgrade cancelled. You weren't charged.") },
      }).open();
    } catch (error) {
      notify.error(errorMessage(error, "We couldn't open the payment page. Try again."));
    }
  };

  return (
    <section aria-label="Plans" className="grid gap-4 sm:grid-cols-2">
      <PlanCard
        name="Free"
        current={data.plan === "free"}
        price="Free"
        lines={[
          "Mail, calendar and every app in one place",
          "The assistant with your own OpenAI key",
          "History, shortcuts and search",
        ]}
      />
      <PlanCard
        name="Pro"
        current={data.plan === "pro"}
        price={pro ? `${money(pro.price, pro.currency)} a month` : "—"}
        lines={[
          `${pro?.aiChatPerDay ?? 0} assistant chats a day with OneDesk's AI`,
          "Your own Gemini or Claude key, with no daily limit",
          "New mail sorted by priority with OneDesk's AI",
        ]}
      >
        {data.plan === "pro" ? (
          sub?.cancelAtPeriodEnd ? (
            <p className="text-small text-muted-foreground">
              Cancelled. Pro stays on until{" "}
              {sub.currentPeriodEnd ? day(sub.currentPeriodEnd) : "the end of this month"}.
            </p>
          ) : (
            <>
              {sub?.currentPeriodEnd ? (
                <p className="text-small text-muted-foreground">
                  Renews on {day(sub.currentPeriodEnd)}.
                </p>
              ) : null}
              <Button
                variant="outline"
                disabled={cancel.isPending}
                onClick={() => setCancelling(true)}
              >
                {cancel.isPending ? "Cancelling…" : "Cancel Pro…"}
              </Button>
            </>
          )
        ) : (
          <Button
            disabled={!data.configured || start.isPending || confirm.isPending}
            onClick={() => void upgrade()}
          >
            {start.isPending ? "Opening…" : "Upgrade to Pro"}
          </Button>
        )}
      </PlanCard>
      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title="Cancel Pro?"
        description={`You won't be charged again. Pro stays on until ${sub?.currentPeriodEnd ? day(sub.currentPeriodEnd) : "the end of this month"
          }, then you move to Free.`}
        confirmLabel="Cancel Pro"
        onConfirm={() => {
          setCancelling(false);
          cancel.mutate(undefined, {
            onSuccess: () => notify.success("Pro is cancelled. It stays on until the month ends."),
            onError: (error) => notify.error(errorMessage(error, "We couldn't cancel. Try again.")),
          });
        }}
      />
    </section>
  );
}

function PlanCard({
  name,
  price,
  lines,
  current,
  children,
}: {
  name: string;
  price: string;
  lines: string[];
  current: boolean;
  children?: React.ReactNode;
}) {
  return (
    <article
      aria-label={`${name} plan`}
      className={cn(
        "bg-card flex flex-col gap-3 rounded-xl border p-5",
        current && "border-primary",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-h3">{name}</h2>
        {current ? (
          <span className="bg-chip-primary text-primary-strong text-meta rounded-full px-2 py-0.5">
            Your plan
          </span>
        ) : null}
      </div>
      <p className="text-h2">{price}</p>
      <ul className="flex flex-col gap-1.5">
        {lines.map((l) => (
          <li key={l} className="text-small flex gap-2">
            <Check aria-hidden className="text-success mt-0.5 size-4 shrink-0" />
            {l}
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-col items-start gap-2">{children}</div>
    </article>
  );
}

function Usage({ data }: { data: BillingOverview }) {
  const limits = data.plans.find((p) => p.plan === data.plan);
  const rows = [
    { label: "Assistant chats", used: data.usageToday.chat, limit: limits?.aiChatPerDay ?? 0 },
    { label: "Mail sorted", used: data.usageToday.classify, limit: limits?.aiClassifyPerDay ?? 0 },
  ];
  return (
    <section aria-label="Today" className="bg-card flex flex-col gap-3 rounded-xl border p-5">
      <h2 className="text-h3">Today, with OneDesk&apos;s AI</h2>
      {data.plan === "free" ? (
        <p className="text-small text-muted-foreground">
          On Free the assistant uses your own key, so there&apos;s nothing to count here.
        </p>
      ) : (
        rows.map((r) => (
          <div key={r.label} className="flex flex-col gap-1">
            <div className="text-small flex justify-between">
              <span>{r.label}</span>
              <span className="text-muted-foreground">
                {r.used} of {r.limit}
              </span>
            </div>
            <Progress
              value={r.limit ? Math.min(100, (r.used / r.limit) * 100) : 0}
              aria-label={`${r.label}: ${r.used} of ${r.limit} used today`}
            />
          </div>
        ))
      )}
    </section>
  );
}

const PAYMENT_STATUS = { captured: "Paid", failed: "Failed", refunded: "Refunded" } as const;

function Payments({ data }: { data: BillingOverview }) {
  return (
    <section aria-label="Payments" className="bg-card flex flex-col gap-3 rounded-xl border p-5">
      <h2 className="text-h3">Payments</h2>
      {data.payments.length === 0 ? (
        <p className="text-small text-muted-foreground">No payments yet.</p>
      ) : (
        <table className="text-small w-full">
          <thead>
            <tr className="text-muted-foreground text-left">
              <th scope="col" className="py-1 font-normal">
                Date
              </th>
              <th scope="col" className="py-1 font-normal">
                Amount
              </th>
              <th scope="col" className="py-1 font-normal">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {data.payments.map((p) => (
              <tr key={p.id} className="border-t">
                <td className="py-2">{day(p.paidAt)}</td>
                <td className="py-2">{money(p.amount, p.currency)}</td>
                <td className={cn("py-2", p.status === "failed" && "text-destructive")}>
                  {PAYMENT_STATUS[p.status]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}