import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { env } from "~/env.js";
import { GlobalProviders } from "~/providers/global";
import { manrope, manropeExt } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "OneDesk",
  description: "A single desk for all your work tools.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // next-themes sets the theme class and color-scheme on <html> before hydration,
    // so the server HTML can't know them: warnings are suppressed for this element only.
    <html lang="en" suppressHydrationWarning>
      <body className={`${manrope.variable} ${manropeExt.variable} font-sans antialiased`}>
        <ClerkProvider
          signInUrl={env.NEXT_PUBLIC_CLERK_SIGN_IN_URL}
          signUpUrl={env.NEXT_PUBLIC_CLERK_SIGN_UP_URL}
          afterSignOutUrl="/"
        >
          <GlobalProviders>{children}</GlobalProviders>
        </ClerkProvider>
      </body>
    </html>
  );
}
