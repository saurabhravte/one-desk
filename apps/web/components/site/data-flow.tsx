/**
 * How data moves (T9.2), as an SVG with dashes that flow along each link. The flow
 * stops under reduced motion; the list under it says the same in words.
 */
const NODES = [
  { id: "you", x: 20, y: 110, w: 150, title: "You", sub: "Browser or phone" },
  { id: "api", x: 300, y: 110, w: 170, title: "OneDesk", sub: "Checks every request" },
  { id: "db", x: 300, y: 250, w: 170, title: "Your data", sub: "Isolated, keys encrypted" },
  { id: "google", x: 600, y: 30, w: 160, title: "Google", sub: "Gmail and Calendar" },
  { id: "ai", x: 600, y: 190, w: 160, title: "AI provider", sub: "Your key, or Pro" },
] as const;

const LINKS = [
  { d: "M170 138 H300", label: "Your requests, signed in" },
  { d: "M385 166 V250", label: "Only your rows" },
  { d: "M470 125 C540 125 530 58 600 58", label: "Read and send, when you say so" },
  {
    d: "M470 150 C540 150 530 218 600 218",
    label: "Your questions, plus short snippets for search",
  },
  { d: "M600 70 C540 70 530 100 470 100", label: "Instant updates", back: true },
] as const;

export function DataFlow() {
  return (
    <figure className="flex flex-col gap-5">
      <div className="bg-card overflow-x-auto rounded-2xl border p-4">
        <svg
          viewBox="0 0 780 320"
          className="min-w-[640px]"
          role="img"
          aria-labelledby="flow-title flow-desc"
        >
          <title id="flow-title">How your data moves through OneDesk</title>
          <desc id="flow-desc">
            You talk to OneDesk, which checks every request. OneDesk keeps your data apart from
            everyone else&apos;s, reads and sends through Google when you say so, sends your
            questions and short snippets for search to your AI provider, and gets instant updates
            from Google.
          </desc>
          <style>{`
            .flow { stroke-dasharray: 6 8; animation: flow 1.2s linear infinite; }
            .flow.back { animation-direction: reverse; }
            @keyframes flow { to { stroke-dashoffset: -28; } }
            @media (prefers-reduced-motion: reduce) { .flow { animation: none; } }
          `}</style>
          {LINKS.map((l) => (
            <path
              key={l.label}
              d={l.d}
              fill="none"
              strokeWidth={2}
              className={`flow stroke-brand ${"back" in l ? "back" : ""}`}
            />
          ))}
          {NODES.map((n) => (
            <g key={n.id}>
              <rect
                x={n.x}
                y={n.y}
                width={n.w}
                height={56}
                rx={12}
                className="fill-background stroke-border"
                strokeWidth={1.5}
              />
              <text x={n.x + 14} y={n.y + 24} className="fill-foreground text-[14px] font-semibold">
                {n.title}
              </text>
              <text x={n.x + 14} y={n.y + 43} className="fill-muted-foreground text-[12px]">
                {n.sub}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <figcaption>
        <ul className="text-body text-muted-foreground grid gap-2 sm:grid-cols-2">
          {LINKS.map((l) => (
            <li key={l.label} className="flex items-start gap-2">
              <span aria-hidden className="bg-brand mt-2 size-1.5 shrink-0 rounded-full" />
              {l.label}
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
