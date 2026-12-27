import Link from "next/link";
import { BrandMark } from "~/components/app/brand-mark";
import { ThemeToggle } from "~/components/theme-toggle";

/** Public footer: the same links as the header, plus the theme on small screens. */
export function SiteFooter() {
  return (
    <footer className="border-t">
      <div className="text-meta text-muted-foreground mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:px-6">
        <div className="flex items-center gap-2">
          <BrandMark className="size-5" />
          <span>OneDesk · A single desk for all your work tools.</span>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap items-center gap-4 sm:ml-auto">
          <Link href="/how-it-works" className="hover:text-foreground">
            How it works
          </Link>
          <Link href="/sign-in" className="hover:text-foreground">
            Sign in
          </Link>
          <Link href="/sign-up" className="hover:text-foreground">
            Create an account
          </Link>
          <ThemeToggle className="md:hidden" />
        </nav>
      </div>
    </footer>
  );
}
