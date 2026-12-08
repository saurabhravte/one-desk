import type { Metadata } from "next";
import { AppEntry } from "./app-entry";

export const metadata: Metadata = { title: "OneDesk" };

/**
 * /app and every /app/* address (ARCHITECTURE §3). Next never routes inside /app:
 * this one page hands the URL to the TanStack Router app, so every deep link works.
 */
export default function AppPage() {
  return <AppEntry />;
}
