"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";

const DemoCharts = lazy(() => import("./demo-charts").then((m) => ({ default: m.DemoCharts })));

/**
 * The chart library loads when the charts are about to scroll into view, or a few
 * seconds after the page settles, instead of with the page (T9.6).
 */
export function LazyDemoCharts() {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(el);
    // Load anyway once the page has settled, so screen readers get the data tables too.
    const idle = setTimeout(() => setNear(true), 4_000);
    return () => {
      observer.disconnect();
      clearTimeout(idle);
    };
  }, []);
  const placeholder = (
    <div className="grid gap-5 lg:grid-cols-3" aria-hidden>
      {[0, 1, 2].map((i) => (
        <div key={i} className="bg-card h-[21rem] rounded-2xl border" />
      ))}
    </div>
  );
  return (
    <div ref={ref}>
      {near ? <Suspense fallback={placeholder}>{<DemoCharts />}</Suspense> : placeholder}
    </div>
  );
}
