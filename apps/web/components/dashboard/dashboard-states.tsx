import { Link } from "@tanstack/react-router";
import { Star, WarningCircle } from "iconoir-react";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import type { DashboardMail } from "~/lib/dashboard-types";

/** DESIGN §2.4: urgent = solid orange pill, important = violet outline; text + icon always. */
export function PriorityPill({ priority }: { priority: DashboardMail["priority"] }) {
  if (priority === "urgent") {
    return (
      <span className="bg-primary text-primary-foreground text-meta inline-flex items-center gap-1 rounded-full px-2 py-0.5">
        <WarningCircle aria-hidden className="size-3.5" />
        Urgent
      </span>
    );
  }
  if (priority === "important") {
    return (
      <span className="border-highlight text-highlight text-meta inline-flex items-center gap-1 rounded-full border px-2 py-0.5">
        <Star aria-hidden className="size-3.5" />
        Important
      </span>
    );
  }
  return (
    <span className="text-meta text-muted-foreground">{priority === "low" ? "Low" : "Normal"}</span>
  );
}

/** DESIGN §6 empty state: icon, one-line title, one-line help, one button. */
export function EmptyState({
  Icon,
  title,
  help,
  action,
}: {
  Icon: typeof Star;
  title: string;
  help: string;
  action?: { label: string; to: "/integrations" };
}) {
  return (
    <Empty className="border-0 p-4 md:p-6">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon aria-hidden />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{help}</EmptyDescription>
      </EmptyHeader>
      {action ? (
        <EmptyContent>
          <Button asChild>
            <Link to={action.to}>{action.label}</Link>
          </Button>
        </EmptyContent>
      ) : null}
    </Empty>
  );
}
