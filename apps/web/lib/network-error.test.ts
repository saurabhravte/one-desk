import { describe, expect, it } from "vitest";
import { apiAddresses, isNetworkError } from "./network-error";

class TRPCClientError extends Error {
  override name = "TRPCClientError";
}

describe("isNetworkError", () => {
  it.each(["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."])(
    "spots a browser fetch failure: %s",
    (message) => {
      expect(isNetworkError(new TypeError(message))).toBe(true);
      expect(isNetworkError(new TRPCClientError(message, { cause: new TypeError(message) }))).toBe(
        true,
      );
    },
  );

  it("ignores errors the server sent back", () => {
    expect(isNetworkError(new TRPCClientError("UNAUTHORIZED"))).toBe(false);
    expect(isNetworkError(new TypeError("x is undefined"))).toBe(false);
    expect(isNetworkError("Failed to fetch")).toBe(false);
  });
});

it("derives the health check from the API address", () => {
  expect(apiAddresses()).toEqual({ api: "http://api.test/trpc", health: "http://api.test/health" });
});
