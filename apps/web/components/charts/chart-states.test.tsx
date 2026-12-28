import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ChartBoundary, ChartEmpty, ChartError } from "./chart-states";

let shouldThrow = true;
function Flaky() {
  if (shouldThrow) throw new Error("draw failed");
  return <p>Chart drawn</p>;
}

describe("chart states", () => {
  it("says when there's nothing to show", () => {
    render(<ChartEmpty message="Nothing happened in the last 7 days." />);
    expect(screen.getByText("Nothing happened in the last 7 days.")).toBeTruthy();
  });

  it("shows an error with a way to try again", async () => {
    const onRetry = vi.fn();
    render(<ChartError message="That didn't load." onRetry={onRetry} />);
    expect(screen.getByRole("alert").textContent).toContain("That didn't load.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("keeps the page when a chart fails to draw, and draws it again on Try again", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ChartBoundary
        fallback={(retry) => <ChartError message="This chart couldn't be drawn." onRetry={retry} />}
      >
        <Flaky />
      </ChartBoundary>,
    );
    expect(screen.getByRole("alert").textContent).toContain("This chart couldn't be drawn.");
    expect(warn).toHaveBeenCalledWith("[chart] Could not draw a chart: Error");

    shouldThrow = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("Chart drawn")).toBeTruthy();
    warn.mockRestore();
    error.mockRestore();
  });
});
