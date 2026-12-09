"use client";

import { useClerk } from "@clerk/nextjs";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { LogOut, NavArrowDown, Settings } from "iconoir-react";
import { Avatar, AvatarFallback, AvatarImage } from "~/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "~/components/ui/sidebar";
import { Skeleton } from "~/components/ui/skeleton";
import { ThemeToggle } from "~/components/theme-toggle";
import { QUERY_TIMES } from "~/lib/query-client";
import { useTRPC } from "~/trpc/client";

function initials(first: string | null, last: string | null, email: string): string {
  const letters = [first, last]
    .filter((s): s is string => Boolean(s?.trim()))
    .map((s) => s.trim()[0]!.toUpperCase())
    .join("");
  return letters || email[0]!.toUpperCase();
}

/** Bottom of the sidebar (reference B): who's signed in, their plan, and a menu. */
export function UserMenu() {
  const trpc = useTRPC();
  const { signOut } = useClerk();
  const { data } = useQuery({ ...trpc.auth.me.queryOptions(), ...QUERY_TIMES.account });

  if (!data) {
    return (
      <div className="flex items-center gap-3 p-2" aria-hidden>
        <Skeleton className="size-9 rounded-full" />
        <Skeleton className="h-4 flex-1" />
      </div>
    );
  }

  const { user } = data;
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email;
  const plan = user.plan === "pro" ? "Pro plan" : "Free plan";

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="bg-card data-[state=open]:bg-sidebar-accent border shadow-xs"
            >
              <Avatar className="size-8">
                {user.imageUrl ? <AvatarImage src={user.imageUrl} alt="" /> : null}
                <AvatarFallback className="bg-chip-primary text-primary-strong text-meta">
                  {initials(user.firstName, user.lastName, user.email)}
                </AvatarFallback>
              </Avatar>
              <span className="flex min-w-0 flex-1 flex-col text-left">
                <span className="text-label truncate">{name}</span>
                <span className="text-meta text-muted-foreground truncate">{plan}</span>
              </span>
              <NavArrowDown aria-hidden className="text-muted-foreground" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-64">
            <DropdownMenuLabel className="flex flex-col">
              <span>{name}</span>
              <span className="text-meta text-muted-foreground font-normal">{user.email}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <div className="flex items-center justify-between gap-2 px-2 py-1.5">
              <span className="text-label">Theme</span>
              <ThemeToggle />
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/settings">
                <Settings aria-hidden />
                Settings
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void signOut({ redirectUrl: "/" })}>
              <LogOut aria-hidden />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
