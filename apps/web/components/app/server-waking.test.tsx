import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ServerWaking } from "./server-waking";

function Page({ fetcher }: { fetcher: () => Promise<string> }) {
  const query = useQuery({ queryKey: ["page"], queryFn: fetcher });
  return <p>{query.data ?? "Loading…"}</p>;
}

function setup(fetcher: () => Promise<string>) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: 3, retryDelay: 10 } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ServerWaking />
      <Page fetcher={fetcher} />
    </QueryClientProvider>,
  );
}

describe("ServerWaking", () => {
  it("says the server is waking while requests can't reach it, and goes once it answers", async () => {
    let calls = 0;
    let wake!: () => void;
    const awake = new Promise<void>((resolve) => (wake = resolve));
    setup(async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("Failed to fetch");
      await awake;
      return "Your desk";
    });

    expect(await screen.findByRole("status")).toBeTruthy();
    expect(screen.getByText("Waking up the server.")).toBeTruthy();

    await act(async () => wake());
    expect(await screen.findByText("Your desk")).toBeTruthy();
    expect(screen.queryByText("Waking up the server.")).toBeNull();
  });

  it("stays hidden when the server answers with an error", async () => {
    let calls = 0;
    setup(async () => {
      calls += 1;
      if (calls === 1) throw new Error("Something went wrong on our side.");
      return "Your desk";
    });
    expect(await screen.findByText("Your desk")).toBeTruthy();
    expect(screen.queryByText("Waking up the server.")).toBeNull();
  });
});
