import { TRPCClientError } from "@trpc/client";
import { describe, expect, it } from "vitest";
import { errorMessage } from "./error-message";

const trpcError = (message: string, httpStatus: number) =>
  Object.assign(new TRPCClientError(message), { data: { httpStatus } });

describe("errorMessage", () => {
  it("passes on the API's own plain message", () => {
    expect(errorMessage(trpcError("That return address isn't allowed.", 400))).toBe(
      "That return address isn't allowed.",
    );
    expect(errorMessage(trpcError("We couldn't reach Corsair. Try again.", 502))).toBe(
      "We couldn't reach Corsair. Try again.",
    );
  });

  it("never shows an unexpected server error's text", () => {
    expect(
      errorMessage(trpcError("Something went wrong on our side. Try again.", 500), "Nope."),
    ).toBe("Nope.");
    expect(errorMessage(new Error("TypeError: x is undefined"), "Nope.")).toBe("Nope.");
  });

  it("recognises errors from another copy of @trpc/client (pnpm peer variants)", () => {
    class TRPCClientError extends Error {
      override name = "TRPCClientError";
      data = { httpStatus: 429 };
    }
    expect(errorMessage(new TRPCClientError("Too many requests. Wait a minute."))).toBe(
      "Too many requests. Wait a minute.",
    );
  });

  it("explains a network failure", () => {
    expect(errorMessage(new TypeError("Failed to fetch"))).toMatch(
      /couldn't reach the OneDesk server/,
    );
  });
});
