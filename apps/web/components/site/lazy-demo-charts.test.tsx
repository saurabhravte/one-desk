import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LazyDemoCharts } from "./lazy-demo-charts";

// The chart code can't be downloaded (a flaky connection).
vi.mock("./demo-charts", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

describe("LazyDemoCharts", () => {
  it("says the charts didn't load and offers Try again", async () => {
    render(<LazyDemoCharts />);
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The charts didn't load. Check your connection and try again.",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});
