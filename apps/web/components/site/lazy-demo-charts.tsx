"use client";

import { useEffect, useRef, useState } from "react";
import { ChartBoundary, ChartError } from "~/components/charts/chart-states";

type Loaded = { DemoCharts: typeof import("./demo-charts").DemoCharts };
type Load = { status: "waiting" } | { status: "failed" } | ({ status: "ready" } & Loaded);

/**
 * The chart library loads when the charts are about to scroll into view, or a few
 * seconds after the page settles, instead of with the page (T9.6). If the download
 * fails (a flaky connection), the reader gets a message and a way to try again.
 */
export function LazyDemoCharts() {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<Load>({ status: "waiting" });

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

  useEffect(() => {
    if (!near) return;
    let live = true;
    import("./demo-charts").then(
      (m) => {
        if (live) setLoad({ status: "ready", DemoCharts: m.DemoCharts });
      },
      () => {
        if (live) setLoad({ status: "failed" });
      },
    );
    return () => {
      live = false;
    };
  }, [near, attempt]);

  const retry = () => {
    setLoad({ status: "waiting" });
    setAttempt((n) => n + 1);
  };
  const failed = (
    <ChartError
      className="bg-card h-84 rounded-2xl"
      message="The charts didn't load. Check your connection and try again."
      onRetry={retry}
    />
  );
  const placeholder = (
    <div className="grid gap-5 lg:grid-cols-3" aria-hidden>
      {[0, 1, 2].map((i) => (
        <div key={i} className="bg-card h-84 animate-pulse rounded-2xl border" />
      ))}
    </div>
  );

  return (
    <div ref={ref}>
      {load.status === "ready" ? (
        <ChartBoundary fallback={() => failed}>
          <load.DemoCharts />
        </ChartBoundary>
      ) : load.status === "failed" ? (
        failed
      ) : (
        placeholder
      )}
    </div>
  );
}
