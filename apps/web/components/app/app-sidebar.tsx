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
import { APP_INFO } from "~/components/integrations/apps";
import { STATUS_LABEL } from "~/components/integrations/status-chip";
import { useIntegrations } from "~/hooks/api/integrations";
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
  const integrations = useIntegrations();
  const apps = integrations.data?.apps ?? [];
  const gmail = apps.find((a) => a.provider === "gmail");
  const connected = apps.filter((a) => a.status === "connected" || a.status === "needs_reconnect");
  const googleTitle =
    gmail?.status === "connected" && gmail.accountEmail ? gmail.accountEmail : "Google account";
  const googleStatus = gmail ? STATUS_LABEL[gmail.status] : "Not connected";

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
        {/* Google account card: shows the connected Gmail address (T2.4). */}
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
                  <span className="text-label truncate">{googleTitle}</span>
                  <span
                    className={`text-meta truncate ${gmail?.status === "needs_reconnect" ? "text-destructive" : "text-muted-foreground"}`}
                  >
                    {googleStatus}
                  </span>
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
            {connected.length > 0 ? (
              <SidebarMenu aria-label="Connected apps">
                {connected.map((app) => {
                  const { Icon } = APP_INFO[app.provider];
                  const to = app.provider === "gmail" ? "/inbox" : "/calendar";
                  const label =
                    app.status === "needs_reconnect"
                      ? `${app.name} (needs reconnecting)`
                      : app.name;
                  return (
                    <SidebarMenuItem key={app.provider}>
                      <SidebarMenuButton asChild tooltip={label}>
                        <Link to={app.status === "needs_reconnect" ? "/integrations" : to}>
                          <Icon aria-hidden />
                          <span className="truncate">{app.name}</span>
                          {app.status === "needs_reconnect" ? (
                            <span className="text-meta text-destructive ml-auto">Reconnect</span>
                          ) : null}
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            ) : integrations.isPending ? null : (
              <p className="text-meta text-muted-foreground px-2 py-1 group-data-[collapsible=icon]:hidden">
                Nothing connected yet.
              </p>
            )}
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