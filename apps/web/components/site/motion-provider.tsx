"use client";

import { MotionConfig } from "motion/react";

/** Public pages follow the device's reduced-motion setting: fades only (DESIGN §7). */
export function SiteMotion({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
