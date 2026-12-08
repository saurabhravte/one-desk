import Link from "next/link";
import { ThemeToggle } from "~/components/theme-toggle";

/**
 * Placeholder landing page until the Home page design arrives (Phase 9).
 * Static: it never calls the API.
 */
export default function Home() {
  return (
    <main id="main" className="relative flex min-h-screen items-center justify-center p-6">
      <ThemeToggle className="absolute top-4 right-4" />
      <div className="flex max-w-md flex-col items-center gap-6 text-center">
        <h1 className="text-display">OneDesk</h1>
        <p className="text-lead text-muted-foreground">A single desk for all your work tools.</p>
        <div className="flex gap-3">
          <Link
            href="/app"
            className="text-button rounded-md bg-primary px-4 py-2 text-primary-foreground outline-offset-2 focus-visible:outline-2"
          >
            Open your desk
          </Link>
          <Link
            href="/sign-up"
            className="text-button rounded-md border px-4 py-2 outline-offset-2 focus-visible:outline-2"
          >
            Create an account
          </Link>
        </div>
      </div>
    </main>
  );
}
