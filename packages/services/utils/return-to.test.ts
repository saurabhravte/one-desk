import { describe, expect, it } from "vitest";
import { defaultReturnTo, resolveReturnTo } from "./return-to";

const web = { webUrl: "https://onedesk.test", mobileScheme: "onedesk" };

describe("returnTo allowlist", () => {
  it("defaults to the Connect apps page", () => {
    expect(resolveReturnTo(undefined, web)).toBe("https://onedesk.test/app/integrations");
    expect(resolveReturnTo("", web)).toBe("https://onedesk.test/app/integrations");
    expect(defaultReturnTo("https://onedesk.test/x")).toBe("https://onedesk.test/app/integrations");
  });

  it.each([
    ["/app/inbox", "https://onedesk.test/app/inbox"],
    ["/app", "https://onedesk.test/app"],
    ["/app/integrations?connected=gmail", "https://onedesk.test/app/integrations?connected=gmail"],
    ["https://onedesk.test/app/calendar", "https://onedesk.test/app/calendar"],
    ["onedesk://integrations/done", "onedesk://integrations/done"],
  ])("allows %s", (input, output) => {
    expect(resolveReturnTo(input, web)).toBe(output);
  });

  it.each([
    "https://evil.example/app",
    "//evil.example/app",
    "/\\evil.example",
    "https://onedesk.test.evil.example/app",
    "https://user:pass@onedesk.test/app",
    "http://onedesk.test/app", // other scheme = other origin
    "/sign-in",
    "/applesauce",
    "javascript:alert(1)",
    "data:text/html,hi",
    "otherapp://x",
    "/app/\u0000",
    "not a url",
  ])("refuses %s", (input) => {
    expect(() => resolveReturnTo(input, web)).toThrow("returnTo not allowed");
  });

  it("refuses deep links when no mobile scheme is configured", () => {
    expect(() =>
      resolveReturnTo("onedesk://x", { webUrl: "https://onedesk.test", mobileScheme: undefined }),
    ).toThrow();
  });
});
