import type { Metadata } from "next";
import Link from "next/link";
import { HeroDemo } from "~/components/site/hero-demo";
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
  title: "OneDesk · A single desk for all your work tools",
  description:
    "Gmail, Calendar and your other work tools in one place, with an assistant that asks before it acts.",
};

const SECTIONS = [
  {
    title: "Mail sorted by what matters",
    line: "Important mail rises to the top, so the rest can wait.",
    frame: "Inbox",
    preview: <InboxPreview />,
  },
  {
    title: "Your week at a glance",
    line: "Meetings from Google Calendar, in one week view you can change with a click or a sentence.",
    frame: "Calendar",
    preview: <CalendarPreview />,
  },
  {
    title: "An assistant that asks first",
    line: "Every email and every change shows up as a preview. You say yes, or edit it.",
    frame: "Assistant",
    preview: <AssistantPreview />,
  },
  {
    title: "Your other tools, one click away",
    line: "Drive, Docs, Sheets, Slack, GitHub and Jira live next to your mail.",
    frame: "Apps",
    preview: <AppsPreview />,
  },
];

/** Home (T9.1): hero + demo loop, four sections, a closing call to action. Static. */
export default function Home() {
  return (
    <>
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pt-12 pb-16 sm:px-6 md:pt-20 lg:grid-cols-[1fr_1.1fr] lg:gap-14">
        <div className="flex flex-col gap-6">
          <h1 className="text-display text-balance">
            All your work, <span className="text-primary dark:text-brand">one calm desk.</span>
          </h1>
          <p className="text-lead text-muted-foreground max-w-xl">
            Gmail, Calendar and your other tools in one place, with an assistant that asks before it
            acts.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/sign-up" className={cn(buttonVariants({ size: "lg" }))}>
              Get started free
            </Link>
            <Link
              href="/how-it-works"
              className={cn(buttonVariants({ variant: "outline", size: "lg" }))}
            >
              See how it works
            </Link>
          </div>
          <ul className="text-meta text-muted-foreground flex flex-wrap gap-x-5 gap-y-1">
            <li>Undo for every change</li>
            <li>Your AI key stays encrypted</li>
            <li>Works with your Google account</li>
          </ul>
        </div>
        <HeroDemo />
      </section>

      <div className="bg-muted/40 border-y">
        <div className="mx-auto flex max-w-6xl flex-col gap-20 px-4 py-20 sm:px-6">
          {SECTIONS.map((s, i) => (
            <Reveal
              key={s.title}
              className={cn(
                "grid items-center gap-8 md:grid-cols-2 md:gap-12",
                i % 2 === 1 && "md:[&>*:first-child]:order-2",
              )}
            >
              <div className="flex flex-col gap-3">
                <h2 className="text-h1">{s.title}</h2>
                <p className="text-body text-muted-foreground max-w-md">{s.line}</p>
              </div>
              <ProductFrame title={s.frame}>{s.preview}</ProductFrame>
            </Reveal>
          ))}
        </div>
      </div>

      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <Reveal className="bg-card flex flex-col items-start gap-5 rounded-2xl border p-8 sm:p-12 md:flex-row md:items-center">
          <div className="flex flex-col gap-2">
            <h2 className="text-h1">Clear your desk in five minutes</h2>
            <p className="text-muted-foreground">
              Connect Google, and your mail and meetings are waiting for you.
            </p>
          </div>
          <Link href="/sign-up" className={cn(buttonVariants({ size: "lg" }), "md:ml-auto")}>
            Get started free
          </Link>
        </Reveal>
      </section>
    </>
  );
}
