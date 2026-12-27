import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "~/components/settings/settings-page";
import { settingsOptions } from "~/hooks/api/settings";

/** /app/settings (T7.5). */
export const Route = createFileRoute("/settings/")({
  loader: ({ context }) => context.queryClient.prefetchQuery(settingsOptions(context.trpc)),
  component: SettingsPage,
});
