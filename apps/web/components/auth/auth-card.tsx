import Link from "next/link";
import { cn } from "~/lib/utils";

/** The frame every auth step sits in: title, short helper line, content, footer. */
export function AuthCard({
  title,
  description,
  children,
  footer,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("w-full max-w-sm", className)}>
      <Link
        href="/"
        className="text-h3 mb-8 inline-block rounded-sm outline-offset-4 focus-visible:outline-2"
      >
        OneDesk
      </Link>
      <h1 className="text-h1">{title}</h1>
      {description ? <p className="text-body text-muted-foreground mt-2">{description}</p> : null}
      <div className="mt-8 flex flex-col gap-6">{children}</div>
      {footer ? <div className="text-label text-muted-foreground mt-8">{footer}</div> : null}
    </div>
  );
}

/** "or" divider between Google and the email form. */
export function AuthDivider() {
  return (
    <div
      className="text-meta text-muted-foreground flex items-center gap-3"
      role="separator"
      aria-label="or"
    >
      <span className="bg-border h-px flex-1" />
      or
      <span className="bg-border h-px flex-1" />
    </div>
  );
}
