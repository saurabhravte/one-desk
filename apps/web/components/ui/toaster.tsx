"use client";

import * as React from "react";
import { toast, Toaster as HotToaster, useToasterStore, type Toast } from "react-hot-toast";

/** At most this many toasts are visible; older ones are dismissed (DESIGN §6). */
const MAX_VISIBLE = 3;

function ToastLimit() {
  const { toasts } = useToasterStore();
  React.useEffect(() => {
    // The store keeps the newest toast first.
    toasts
      .filter((t) => t.visible)
      .slice(MAX_VISIBLE)
      .forEach((t) => toast.dismiss(t.id));
  }, [toasts]);
  return null;
}

/**
 * The app's single toaster: bottom-right, styled with palette tokens.
 * react-hot-toast renders each toast with role="status" and aria-live="polite".
 */
function Toaster() {
  return (
    <>
      <HotToaster
        position="bottom-right"
        gutter={8}
        toastOptions={{
          className: "text-sm font-medium",
          style: {
            background: "var(--popover)",
            color: "var(--popover-foreground)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius)",
            boxShadow: "0 8px 24px -12px color-mix(in oklab, var(--foreground) 35%, transparent)",
          },
        }}
      />
      <ToastLimit />
    </>
  );
}

type UndoToastContentProps = {
  t: Toast;
  message: string;
  undoLabel: string;
  onUndo: () => void | Promise<void>;
};

/** Message + "Undo" button used by `notify.undo` (lib/notify.ts). */
function UndoToastContent({ t, message, undoLabel, onUndo }: UndoToastContentProps) {
  return (
    <div className="flex items-center gap-3">
      <span>{message}</span>
      <button
        type="button"
        className="text-primary hover:bg-accent focus-visible:ring-ring min-h-10 rounded-md px-3 font-semibold focus-visible:ring-2 focus-visible:outline-none"
        onClick={() => {
          toast.dismiss(t.id);
          void onUndo();
        }}
      >
        {undoLabel}
      </button>
    </div>
  );
}

export { Toaster, UndoToastContent };
