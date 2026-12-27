"use client";

import { motion } from "motion/react";

export type Step = { title: string; line: string; preview: React.ReactNode };

/**
 * The five steps (T9.2): a line fills down the left side as the steps scroll into
 * view. With reduced motion the line is simply there.
 */
export function HowSteps({ steps }: { steps: Step[] }) {
  return (
    <ol className="relative flex flex-col gap-14">
      <span aria-hidden className="bg-border absolute top-2 bottom-2 left-[1.1875rem] w-0.5" />
      <motion.span
        aria-hidden
        className="bg-brand absolute top-2 bottom-2 left-[1.1875rem] w-0.5 origin-top"
        initial={{ scaleY: 0 }}
        whileInView={{ scaleY: 1 }}
        viewport={{ once: true, margin: "-120px" }}
        transition={{ duration: 1.6, ease: [0.2, 0, 0, 1] }}
      />
      {steps.map((s, i) => (
        <motion.li
          key={s.title}
          data-reveal
          className="relative grid gap-6 pl-14 md:grid-cols-[1fr_1.2fr] md:items-start"
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.28, ease: [0.2, 0, 0, 1] }}
        >
          <span
            aria-hidden
            className="bg-background text-label border-brand text-brand absolute top-0 left-0 grid size-10 place-items-center rounded-full border-2"
          >
            {i + 1}
          </span>
          <div className="flex flex-col gap-2">
            <h3 className="text-h2">
              <span className="sr-only">Step {i + 1}: </span>
              {s.title}
            </h3>
            <p className="text-muted-foreground max-w-md">{s.line}</p>
          </div>
          {s.preview}
        </motion.li>
      ))}
    </ol>
  );
}
