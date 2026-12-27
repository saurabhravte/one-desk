"use client";

import { motion } from "motion/react";

/**
 * Fades (and, unless reduced motion is on, lifts) its content in once as it scrolls
 * into view (DESIGN §7). Content is in the HTML from the start, for search engines and
 * for people without JavaScript.
 */
export function Reveal({
  children,
  className,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      data-reveal
      className={className}
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.28, ease: [0.2, 0, 0, 1], delay }}
    >
      {children}
    </motion.div>
  );
}
