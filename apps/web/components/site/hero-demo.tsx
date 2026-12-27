"use client";

import { NavArrowLeft, NavArrowRight, Pause, Play } from "iconoir-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { Button } from "~/components/ui/button";
import {
  AssistantPreview,
  DEMO_INBOX,
  InboxRow,
  PreviewCards,
  ProductFrame,
} from "./product-frame";

const ASK = "Move my review with Arjun to Friday and let him know";
const STEPS = [
  { caption: "Ask in plain words", ms: 4200 },
  { caption: "Check what it will do, then say yes", ms: 3800 },
  { caption: "Your inbox, most important first", ms: 4200 },
] as const;
const ARRIVAL_ORDER = [...DEMO_INBOX].sort((a, b) => a.time.localeCompare(b.time) * -1);
const RANK = { high: 0, normal: 1, low: 2 } as const;
const BY_PRIORITY = [...DEMO_INBOX].sort((a, b) => RANK[a.priority] - RANK[b.priority]);

/**
 * The hero's looping demo (DESIGN §7): a request is typed, the preview cards appear,
 * then the inbox sorts itself by importance. It can be paused; with reduced motion it
 * never plays by itself and shows still frames with Previous / Next.
 */
export function HeroDemo() {
  const reduced = useReducedMotion() ?? false;
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const playing = !reduced && !paused;
  const [typed, setTyped] = useState(ASK.length);
  const [sorted, setSorted] = useState(true);

  // Advance through the steps while playing.
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => setStep((s) => (s + 1) % STEPS.length), STEPS[step]!.ms);
    return () => clearTimeout(timer);
  }, [playing, step]);

  // Step 1 types the request; step 3 sorts the inbox a moment after it appears.
  useEffect(() => {
    if (!playing) return;
    if (step === 0) {
      let n = 0;
      const timer = setInterval(() => {
        n += 1;
        setTyped(n);
        if (n >= ASK.length) clearInterval(timer);
      }, 45);
      return () => clearInterval(timer);
    }
    if (step === 2) {
      const reset = setTimeout(() => setSorted(false), 0);
      const sort = setTimeout(() => setSorted(true), 900);
      return () => {
        clearTimeout(reset);
        clearTimeout(sort);
      };
    }
  }, [playing, step]);

  const shownAsk = playing && step === 0 ? ASK.slice(0, typed) : ASK;
  const go = (delta: number) => {
    setPaused(true);
    setTyped(ASK.length);
    setSorted(true);
    setStep((s) => (s + delta + STEPS.length) % STEPS.length);
  };

  return (
    <section aria-label="Product demo" className="flex flex-col gap-3">
      <ProductFrame
        title={step === 2 ? "Inbox" : "Assistant"}
        className="min-h-[18rem] sm:min-h-[22rem]"
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            {step < 2 ? (
              <div className="flex flex-col gap-4">
                <AssistantPreview ask={shownAsk || " "} cards={false} />
                {step === 1 ? (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
                  >
                    <PreviewCards />
                  </motion.div>
                ) : playing ? (
                  <p className="text-meta text-muted-foreground flex items-center gap-2">
                    <span className="bg-brand inline-block h-4 w-0.5 animate-pulse motion-reduce:animate-none" />
                    Writing…
                  </p>
                ) : null}
              </div>
            ) : (
              <InboxRows sorted={sorted} />
            )}
          </motion.div>
        </AnimatePresence>
      </ProductFrame>
      <div className="flex items-center gap-2">
        <p className="text-label mr-auto">
          <span className="text-muted-foreground">
            {step + 1} of {STEPS.length} ·{" "}
          </span>
          {STEPS[step]!.caption}
        </p>
        {reduced ? null : (
          <Button
            variant="ghost"
            size="icon"
            aria-label={paused ? "Play the demo" : "Pause the demo"}
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
          </Button>
        )}
        <Button variant="ghost" size="icon" aria-label="Previous step" onClick={() => go(-1)}>
          <NavArrowLeft aria-hidden />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Next step" onClick={() => go(1)}>
          <NavArrowRight aria-hidden />
        </Button>
      </div>
    </section>
  );
}

function InboxRows({ sorted }: { sorted: boolean }) {
  const rows = sorted ? BY_PRIORITY : ARRIVAL_ORDER;
  return (
    <motion.ul layout className="divide-y rounded-xl border">
      {rows.map((m) => (
        <motion.li key={m.subject} layout transition={{ duration: 0.36, ease: [0.2, 0, 0, 1] }}>
          <InboxRow mail={m} />
        </motion.li>
      ))}
    </motion.ul>
  );
}
