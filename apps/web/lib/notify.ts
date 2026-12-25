import { createElement } from "react";
import { toast } from "react-hot-toast";
import { UndoToastContent } from "~/components/ui/toaster";

/** How long an Undo toast stays (DESIGN §6). */
export const UNDO_TOAST_MS = 6000;

type PromiseMessages<T> = {
  loading: string;
  success: string | ((value: T) => string);
  error: string | ((error: unknown) => string);
};

/**
 * The only way the app shows notifications (RULES §7). Never import `sonner`
 * or call `react-hot-toast` directly from components.
 */
export const notify = {
  success(message: string): string {
    return toast.success(message);
  },

  error(message: string): string {
    return toast.error(message, { duration: UNDO_TOAST_MS });
  },

  /** An error that stays until dismissed; the same `id` is shown once. */
  stickyError(message: string, id: string): string {
    return toast.error(message, { id, duration: Infinity });
  },

  /** Message with an Undo button. `onUndo` runs at most once. */
  undo(
    message: string,
    onUndo: () => void | Promise<void>,
    options: { undoLabel?: string; durationMs?: number } = {},
  ): string {
    let used = false;
    const runOnce = () => {
      if (used) return;
      used = true;
      return onUndo();
    };
    return toast(
      (t) =>
        createElement(UndoToastContent, {
          t,
          message,
          onUndo: runOnce,
          undoLabel: options.undoLabel ?? "Undo",
        }),
      {
        duration: options.durationMs ?? UNDO_TOAST_MS,
      },
    );
  },

  promise<T>(promise: Promise<T>, messages: PromiseMessages<T>): Promise<T> {
    return toast.promise(promise, messages);
  },

  dismiss(id?: string): void {
    toast.dismiss(id);
  },
};