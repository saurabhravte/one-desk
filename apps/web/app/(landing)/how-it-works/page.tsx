import type { Metadata } from "next";
import Link from "next/link";
import { DataFlow } from "~/components/site/data-flow";
import { LazyDemoCharts } from "~/components/site/lazy-demo-charts";
import { HowSteps, type Step } from "~/components/site/how-steps";
import {
  AppsPreview,
  AssistantPreview,
  CalendarPreview,
  InboxPreview,
  ProductFrame,
} from "~/components/site/product-frame";
import { Reveal } from "~/components/site/reveal";
import { buttonVariants } from "~/components/ui/button";
import { cn } from "~/lib/utils";

export const metadata: Metadata = {
  title: "How it works · OneDesk",
  description:
    "Connect Google, bring in your mail and meetings, ask in plain words, check the preview, and undo anything.",
};

const STEPS: Step[] = [
  {
    title: "Connect Google",
    line: "Sign in, then connect Gmail and Calendar in two clicks. Add Drive, Slack, GitHub and the rest whenever you like.",
    preview: (
      <ProductFrame title="Apps">
        <AppsPreview />
      </ProductFrame>
    ),
  },
  {
    title: "Your mail and meetings arrive",
    line: "OneDesk brings in your recent mail and your calendar, and keeps them up to date as things change.",
    preview: (
      <ProductFrame title="Calendar">
        <CalendarPreview />
      </ProductFrame>
    ),
  },
  {
    title: "What matters comes first",
    line: "Important mail rises to the top. Newsletters and receipts wait until you have time.",
    preview: (
      <ProductFrame title="Inbox">
        <InboxPreview />
      </ProductFrame>
    ),
  },
  {
    title: "Ask in plain words",
    line: "“Move my review with Arjun to Friday and let him know.” Use your own AI key, or Pro.",
    preview: (
      <ProductFrame title="Assistant">
        <AssistantPreview cards={false} />
      </ProductFrame>
    ),
  },
  {
    title: "Check it, then say yes",
    line: "Every email and change is shown first. Nothing is sent until you say so, and History can undo it afterwards.",
    preview: (
      <ProductFrame title="Assistant">
        <AssistantPreview />
      </ProductFrame>
    ),
  },
];

/** How it works (T9.2): five steps, the data flow, three demo charts. Static. */
export default function HowItWorks() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-24 px-4 py-14 sm:px-6 md:py-20">
      <header className="flex max-w-2xl flex-col gap-4">
        <h1 className="text-display text-balance">How OneDesk works</h1>
        <p className="text-lead text-muted-foreground">
          Five steps from a busy inbox to a calm desk.
        </p>
      </header>

      <section aria-labelledby="steps-heading" className="flex flex-col gap-10">
        <h2 id="steps-heading" className="sr-only">
          The five steps
        </h2>
        <HowSteps steps={STEPS} />
      </section>

      <Reveal>
        <section aria-labelledby="flow-heading" className="flex flex-col gap-6">
          <div className="flex max-w-2xl flex-col gap-2">
            <h2 id="flow-heading" className="text-h1">
              Where your data goes
            </h2>
            <p className="text-muted-foreground">
              Every request is checked, your data is kept apart from everyone else&apos;s, and
              nothing leaves without a reason.
            </p>
          </div>
          <DataFlow />
        </section>
      </Reveal>

      <Reveal>
        <section aria-labelledby="charts-heading" className="flex flex-col gap-6">
          <div className="flex max-w-2xl flex-col gap-2">
            <h2 id="charts-heading" className="text-h1">
              What a month can look like
            </h2>
            <p className="text-muted-foreground">
              An example of the difference, with made-up numbers.
            </p>
          </div>
          <LazyDemoCharts />
        </section>
      </Reveal>

      <Reveal className="bg-card flex flex-col items-start gap-5 rounded-2xl border p-8 sm:p-12 md:flex-row md:items-center">
        <div className="flex flex-col gap-2">
          <h2 className="text-h1">Ready when you are</h2>
          <p className="text-muted-foreground">Free to start. Connect Google in two clicks.</p>
        </div>
        <Link href="/sign-up" className={cn(buttonVariants({ size: "lg" }), "md:ml-auto")}>
          Get started free
        </Link>
      </Reveal>
    </div>
  );
}
