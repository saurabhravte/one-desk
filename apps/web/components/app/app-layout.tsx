"use client";

import { Link } from "@tanstack/react-router";
import { EditPencil, Search, ViewColumns3 } from "iconoir-react";
import { useShortcuts } from "~/components/shortcuts/shortcuts-provider";
import { Button } from "~/components/ui/button";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "~/components/ui/sidebar";
import { ReconnectBanner } from "~/components/integrations/reconnect-banner";
import { AppSidebar } from "./app-sidebar";
import { ServerWaking } from "./server-waking";

/**
 * Signed-in frame (T1.29): skip link, sidebar, a slim top bar (menu on phones,
 * Search and Write everywhere) and the page in <main id="main">.
 */
export function AppLayout({ children }: { children: React.ReactNode }) {
  const shortcuts = useShortcuts();
  return (
    <SidebarProvider>
      <a
        href="#main"
        className="bg-primary text-primary-foreground text-button sr-only z-50 rounded-md px-4 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <AppSidebar />
      <SidebarInset id="main" tabIndex={-1} className="min-w-0 outline-none">
        <header className="bg-background/80 sticky top-0 z-10 flex h-14 items-center gap-2 px-4 backdrop-blur sm:px-6">
          <SidebarTrigger className="md:hidden" />
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              aria-label="Quick overview (Ctrl or Command J)"
              onClick={() => shortcuts.open("overview")}
            >
              <ViewColumns3 aria-hidden />
              <span className="hidden sm:inline">Overview</span>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link to="/search">
                <Search aria-hidden />
                <span className="hidden sm:inline">Search</span>
              </Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/compose">
                <EditPencil aria-hidden />
                Write
              </Link>
            </Button>
          </div>
        </header>
        <ServerWaking />
        <ReconnectBanner />
        {children}
      </SidebarInset>
    </SidebarProvider>
  );
}
