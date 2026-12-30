import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { ApiWarmUp } from "~/components/site/api-warm-up";
import { ThemeToggle } from "~/components/theme-toggle";
import { AuthProviders } from "~/providers/auth";

/** Sign-in and sign-up pages. Someone already signed in goes straight to their desk. */
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = await auth();
  if (isAuthenticated) redirect("/app");
  return (
    <AuthProviders>
      <ApiWarmUp />
      <main
        id="main"
        className="relative flex min-h-screen items-start justify-center px-6 py-16 sm:items-center"
      >
        <ThemeToggle className="absolute top-4 right-4" />
        {children}
      </main>
    </AuthProviders>
  );
}
