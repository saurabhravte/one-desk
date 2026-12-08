import { createFileRoute, Link } from "@tanstack/react-router";
import { ComingSoon } from "~/components/app/coming-soon";

/** Temporary links until the dashboard (T1.28b) and sidebar (T1.29) arrive. */
const SECTIONS = [
  { to: "/inbox", label: "Inbox" },
  { to: "/compose", label: "Write an email" },
  { to: "/calendar", label: "Calendar" },
  { to: "/integrations", label: "Integrations" },
  { to: "/ai", label: "Assistant" },
  { to: "/history", label: "History" },
  { to: "/requests", label: "Feature requests" },
  { to: "/search", label: "Search" },
  { to: "/settings", label: "Settings" },
] as const;

export const Route = createFileRoute("/")({
  component: () => (
    <ComingSoon
      title="Your desk"
      phase={1}
      description="Your day at a glance: mail, meetings and a quote."
    >
      <nav aria-label="Sections">
        <ul className="flex flex-wrap gap-3">
          {SECTIONS.map((s) => (
            <li key={s.to}>
              <Link
                to={s.to}
                className="text-label text-primary-strong rounded-sm underline-offset-4 hover:underline"
              >
                {s.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </ComingSoon>
  ),
});
