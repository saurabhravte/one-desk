"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check, Xmark } from "iconoir-react";
import { Button } from "~/components/ui/button";
import { Progress } from "~/components/ui/progress";
import { dashboardSummaryOptions } from "~/hooks/api/dashboard";
import type { DashboardSummary } from "~/lib/dashboard-types";
import { notify } from "~/lib/notify";
import { useTRPC, useTRPCClient } from "~/trpc/client";

type Step = { id: string; label: string; done: boolean; action?: string };

/** The steps, from real progress only (T2.8). */
export function onboardingSteps(summary: DashboardSummary): Step[] {
  return [
    { id: "account", label: "Create your OneDesk account", done: true },
    {
      id: "gmail",
      label: "Connect Gmail",
      done: summary.gmail.connected,
      action: "Connect Gmail",
    },
    {
      id: "calendar",
      label: "Connect Google Calendar",
      done: summary.calendar.connected,
      action: "Connect Calendar",
    },
  ];
}

/**
 * "Get set up" card on the home page (T2.8, DESIGN §10 "Onboarding"): shows real
 * progress, links each open step to Connect apps, and goes away once everything is
 * done or the person hides it (saved on the account).
 */
export function OnboardingChecklist({ summary }: { summary: DashboardSummary }) {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  const queryKey = dashboardSummaryOptions(trpc).queryKey;
  const dismiss = useMutation({
    mutationFn: () => client.user.dismissChecklist.mutate(),
    onMutate: () => {
      const before = queryClient.getQueryData<DashboardSummary>(queryKey);
      if (before) {
        queryClient.setQueryData<DashboardSummary>(queryKey, {
          ...before,
          onboarding: { checklistDismissed: true },
        });
      }
      return { before };
    },
    onError: (_error, _vars, context) => {
      if (context?.before) queryClient.setQueryData(queryKey, context.before);
      notify.error("We couldn't hide the checklist. Try again.");
    },
  });

  const steps = onboardingSteps(summary);
  const done = steps.filter((s) => s.done).length;
  if (summary.onboarding.checklistDismissed || done === steps.length) return null;

  return (
    <section
      aria-labelledby="setup-heading"
      className="bg-card flex flex-col gap-4 rounded-xl border p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="setup-heading" className="text-h3">
            Get set up
          </h2>
          <p className="text-muted-foreground">
            {done} of {steps.length} done. Connect your apps to fill this page with your day.
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Hide the setup checklist"
          onClick={() => dismiss.mutate()}
        >
          <Xmark aria-hidden />
        </Button>
      </div>
      <Progress value={(done / steps.length) * 100} aria-label="Setup progress" />
      <ol className="flex flex-col gap-2">
        {steps.map((step) => (
          <li key={step.id} className="flex flex-wrap items-center gap-3">
            <span
              className={`flex size-6 shrink-0 items-center justify-center rounded-full border ${
                step.done ? "bg-primary border-primary text-primary-foreground" : ""
              }`}
            >
              {step.done ? <Check aria-hidden className="size-4" /> : null}
            </span>
            <span className={step.done ? "text-muted-foreground line-through" : ""}>
              {step.label}
              <span className="sr-only">{step.done ? " (done)" : " (to do)"}</span>
            </span>
            {!step.done && step.action ? (
              <Button asChild size="sm" variant="outline" className="ml-auto">
                <Link to="/integrations">{step.action}</Link>
              </Button>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
