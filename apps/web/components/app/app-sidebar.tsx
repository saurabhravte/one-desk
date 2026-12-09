"use client";

import { useClerk } from "@clerk/nextjs";
import { Link, useMatchRoute } from "@tanstack/react-router";
import { Google, LogOut, NavArrowDown, Plus, Settings } from "iconoir-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
} from "~/components/ui/sidebar";
import { BrandMark } from "./brand-mark";
import { MAIN_NAV } from "./nav";
import { UserMenu } from "./user-menu";

/**
 * The app sidebar, laid out like reference B (DESIGN §5.1): brand + collapse, the
 * Google account card, main navigation, connected apps, then the user card, Settings
 * and Log out pinned to the bottom. Collapses to icons; a sheet on phones.
 */
export function AppSidebar() {
  const matchRoute = useMatchRoute();
  const { signOut } = useClerk();

  return (
    <Sidebar collapsible="icon" aria-label="Main">
      <SidebarHeader className="gap-3">
        <div className="flex items-center justify-between gap-2 px-1 pt-1">
          <Link
            to="/"
            className="text-h3 flex items-center gap-2 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 group-data-[collapsible=icon]:hidden"
          >
            <BrandMark />
            OneDesk
          </Link>
          <SidebarTrigger className="text-muted-foreground" />
        </div>
        {/* Account switcher card: becomes a real switcher once Google is connected (Phase 2). */}
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              size="lg"
              className="bg-sidebar-accent"
              tooltip="Google account"
            >
              <Link to="/integrations">
                <span className="bg-card flex size-8 items-center justify-center rounded-md border">
                  <Google aria-hidden />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-label truncate">Google account</span>
                  <span className="text-meta text-muted-foreground truncate">Not connected</span>
                </span>
                <NavArrowDown aria-hidden className="text-muted-foreground" />
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {MAIN_NAV.map(({ to, label, Icon, exact }) => {
                const active = Boolean(matchRoute({ to, fuzzy: !exact }));
                return (
                  <SidebarMenuItem key={to}>
                    <SidebarMenuButton asChild isActive={active} tooltip={label}>
                      <Link to={to} aria-current={active ? "page" : undefined}>
                        <Icon aria-hidden />
                        <span>{label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarSeparator />

        <SidebarGroup>
          <SidebarGroupLabel>Connected apps</SidebarGroupLabel>
          <SidebarGroupAction asChild title="Connect an app">
            <Link to="/integrations" aria-label="Connect an app">
              <Plus aria-hidden />
            </Link>
          </SidebarGroupAction>
          <SidebarGroupContent>
            {/* Lists Gmail, Calendar, … once connected (Phase 2). */}
            <p className="text-meta text-muted-foreground px-2 py-1 group-data-[collapsible=icon]:hidden">
              Nothing connected yet.
            </p>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="gap-1">
        <UserMenu />
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              isActive={Boolean(matchRoute({ to: "/settings", fuzzy: true }))}
              tooltip="Settings"
            >
              <Link to="/settings">
                <Settings aria-hidden />
                <span>Settings</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="Log out" onClick={() => void signOut({ redirectUrl: "/" })}>
              <LogOut aria-hidden />
              <span>Log out</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
