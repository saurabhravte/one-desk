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

/** The newest Undo toast still on screen (the `z` key runs it, DESIGN §9). */
let lastUndo: { run: () => void | Promise<void>; toastId: string; until: number } | null = null;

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
    const duration = options.durationMs ?? UNDO_TOAST_MS;
    const toastId = toast(
      (t) =>
        createElement(UndoToastContent, {
          t,
          message,
          onUndo: runOnce,
          undoLabel: options.undoLabel ?? "Undo",
        }),
      { duration },
    );
    lastUndo = { run: runOnce, toastId, until: Date.now() + duration };
    return toastId;
  },

  /** Runs the newest Undo that is still showing. Returns false when there is none. */
  undoLast(): boolean {
    const last = lastUndo;
    lastUndo = null;
    if (!last || Date.now() > last.until) return false;
    toast.dismiss(last.toastId);
    void last.run();
    return true;
  },

  promise<T>(promise: Promise<T>, messages: PromiseMessages<T>): Promise<T> {
    return toast.promise(promise, messages);
  },

  dismiss(id?: string): void {
    toast.dismiss(id);
  },
};
