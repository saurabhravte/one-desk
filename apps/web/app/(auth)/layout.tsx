import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

/** Sign-in and sign-up pages. Someone already signed in goes straight to their desk. */
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = await auth();
  if (isAuthenticated) redirect("/app");
  return (
    <main id="main" className="flex min-h-screen items-start justify-center px-6 py-12 sm:items-center">
      {children}
    </main>
  );
}
