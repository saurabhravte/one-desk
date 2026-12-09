import { cn } from "~/lib/utils";

/** OneDesk mark: an orange tile with a desk line (original artwork). Decorative. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-7 shrink-0", className)}>
      <rect width="24" height="24" rx="7" className="fill-brand" />
      <rect x="5" y="9" width="14" height="2.5" rx="1.25" className="fill-card" />
      <rect x="7" y="12.5" width="2.5" height="6" rx="1.25" className="fill-card" />
      <rect x="14.5" y="12.5" width="2.5" height="6" rx="1.25" className="fill-card" />
    </svg>
  );
}
