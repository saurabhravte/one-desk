/**
 * Placeholder for a page that a later phase builds (TRACKER). It says so plainly
 * instead of looking broken, and keeps the URL deep-linkable from day one.
 */
export function ComingSoon({
  title,
  description,
  phase,
  children,
}: {
  title: string;
  description: string;
  /** TRACKER phase that builds this page. */
  phase: number;
  children?: React.ReactNode;
}) {
  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-4 px-6 py-12">
      <title>{`${title} · OneDesk`}</title>
      <h1 className="text-h1">{title}</h1>
      <p className="text-muted-foreground">{description}</p>
      <p className="text-meta text-secondary-text">Coming in phase {phase}.</p>
      {children}
    </section>
  );
}
