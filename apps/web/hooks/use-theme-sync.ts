"use client";

import { useQuery } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { useEffect } from "react";
import { useTRPC } from "~/trpc/client";
import { settingsOptions } from "./api/settings";

/** Applied once per page load, so a theme chosen in Settings follows you to other devices. */
let applied = false;

export function useThemeSync() {
  const trpc = useTRPC();
  const { data } = useQuery(settingsOptions(trpc));
  const { theme, setTheme } = useTheme();
  useEffect(() => {
    if (applied || !data) return;
    applied = true;
    if (data.theme !== theme) setTheme(data.theme);
  }, [data, theme, setTheme]);
}
