import type { Metadata } from "next";
import { ThemeProviders } from "~/providers/theme";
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
        {/* Clerk and the data client load only on sign-in and app pages (providers/auth). */}
        <ThemeProviders>{children}</ThemeProviders>
      </body>
    </html>
  );
}
