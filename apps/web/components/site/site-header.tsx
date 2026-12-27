import Link from "next/link";
import { BrandMark } from "~/components/app/brand-mark";
import { ThemeToggle } from "~/components/theme-toggle";
import { buttonVariants } from "~/components/ui/button";
import { cn } from "~/lib/utils";

/**
 * Public navbar (DESIGN §5 "Public pages"): logo, How it works, Sign in, Get started,
 * theme. Sticky with a blurred background. Static: no session lookups.
 */
export function SiteHeader() {
  return (
    <header className="bg-background/80 supports-[backdrop-filter]:bg-background/65 sticky top-0 z-40 border-b backdrop-blur">
      <a
        href="#main"
        className="bg-primary text-primary-foreground sr-only z-50 rounded-md px-3 py-2 focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <nav
        aria-label="Main"
        className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:gap-4 sm:px-6"
      >
        <Link
          href="/"
          className="flex items-center gap-2 rounded-md outline-offset-4 focus-visible:outline-2"
        >
          <BrandMark />
          <span className="text-h3">OneDesk</span>
        </Link>
        <Link
          href="/how-it-works"
          className="text-label text-muted-foreground hover:text-foreground ml-2 hidden rounded-md px-2 py-1 outline-offset-2 focus-visible:outline-2 sm:inline"
        >
          How it works
        </Link>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <ThemeToggle className="hidden md:flex" />
          <Link href="/sign-in" className={cn(buttonVariants({ variant: "ghost" }), "px-3")}>
            Sign in
          </Link>
          <Link href="/sign-up" className={buttonVariants()}>
            Get started
          </Link>
        </div>
      </nav>
    </header>
  );
}
