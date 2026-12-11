"use client";

import { TaskResetPassword, TaskSetupMFA, useSession } from "@clerk/nextjs";
import { useAfterAuth } from "~/hooks/use-after-auth";
import { AuthCard } from "./auth-card";

/**
 * Rare: Clerk can require something before a session becomes active (an admin
 * forced a password reset, or two-step setup is required). Clerk's own task
 * screens handle these; afterwards the person continues to where they were going.
 */
export function SessionTasks() {
  const { session } = useSession();
  const { target } = useAfterAuth();
  const task = session?.currentTask?.key;
  const done = target();

  if (task === "reset-password") return <TaskResetPassword redirectUrlComplete={done} />;
  if (task === "setup-mfa") return <TaskSetupMFA redirectUrlComplete={done} />;
  return (
    <AuthCard title="You're all set" description="Nothing else is needed.">
      <a
        className="text-primary text-button rounded-sm underline-offset-4 hover:underline"
        href={done}
      >
        Continue to OneDesk
      </a>
    </AuthCard>
  );
}
