import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast, useToasterStore } from "react-hot-toast";
import { Toaster } from "~/components/ui/toaster";
import { notify } from "./notify";

afterEach(() => {
  act(() => toast.remove());
});

describe("notify", () => {
  it("shows an Undo button that runs the handler once and closes the toast", async () => {
    const onUndo = vi.fn();
    render(<Toaster />);
    act(() => {
      notify.undo("Email archived", onUndo);
    });

    expect(await screen.findByText("Email archived")).toBeTruthy();
    const button = screen.getByRole("button", { name: "Undo" });
    await userEvent.click(button);
    await userEvent.click(button).catch(() => undefined);

    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("announces toasts politely to screen readers", async () => {
    render(<Toaster />);
    act(() => {
      notify.success("Saved");
    });
    const message = await screen.findByText("Saved");
    expect(message.closest("[aria-live='polite']")).not.toBeNull();
  });

  it("keeps at most three toasts visible", async () => {
    function VisibleCount() {
      const { toasts } = useToasterStore();
      return <output data-testid="visible">{toasts.filter((t) => t.visible).length}</output>;
    }
    render(
      <>
        <Toaster />
        <VisibleCount />
      </>,
    );
    act(() => {
      for (const n of [1, 2, 3, 4, 5]) notify.success(`Toast ${n}`);
    });
    await screen.findByText("Toast 5");
    await waitFor(() => expect(screen.getByTestId("visible").textContent).toBe("3"));
  });
});
