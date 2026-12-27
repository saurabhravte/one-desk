"use client";

import { IconoirProvider } from "iconoir-react";
import { ThemeProvider as NextThemesProvider } from "next-themes";

/** One stroke width everywhere; icons scale with text unless a size class is set (DESIGN §4). */
const ICON_DEFAULTS = { strokeWidth: 1.6, width: "1.25em", height: "1.25em" } as const;

/**
 * What every page needs, the public ones included: the theme and icon defaults. Sign-in
 * and the app add Clerk and the data client on top (AuthProviders), so the public pages
 * load neither (T9.6).
 */
export function ThemeProviders({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <IconoirProvider iconProps={ICON_DEFAULTS}>{children}</IconoirProvider>
    </NextThemesProvider>
  );
}
