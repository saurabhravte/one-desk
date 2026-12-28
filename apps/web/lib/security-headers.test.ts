import { describe, expect, it } from "vitest";
import { apiOrigin, clerkFrontendHost, securityHeaders } from "./security-headers.js";

const PK = `pk_test_${Buffer.from("example.clerk.accounts.dev$").toString("base64")}`;
const header = (list: { key: string; value: string }[], key: string) =>
  list.find((h) => h.key === key)?.value;

describe("web security headers (SECURITY §6)", () => {
  it("reads Clerk's host from the publishable key and ignores junk", () => {
    expect(clerkFrontendHost(PK)).toBe("example.clerk.accounts.dev");
    expect(clerkFrontendHost("pk_test_!!!")).toBeNull();
    expect(clerkFrontendHost("not-a-key")).toBeNull();
    expect(clerkFrontendHost(undefined)).toBeNull();
    expect(apiOrigin("https://api.onedesk.app/trpc")).toBe("https://api.onedesk.app");
    expect(apiOrigin("nope")).toBeNull();
  });

  it("allows only our own pages, the API, Clerk and Razorpay, and can't be framed", () => {
    const list = securityHeaders({
      publishableKey: PK,
      apiUrl: "https://api.onedesk.app/trpc",
      production: true,
    });
    const csp = header(list, "Content-Security-Policy")!;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toMatch(/connect-src [^;]*https:\/\/api\.onedesk\.app/);
    expect(csp).toMatch(/script-src [^;]*https:\/\/example\.clerk\.accounts\.dev/);
    expect(csp).toMatch(/script-src [^;]*https:\/\/checkout\.razorpay\.com/);
    // Clerk Protect: its script, its check frame, and its calls on non-443 ports.
    expect(csp).toMatch(/script-src [^;]*https:\/\/\*\.protect\.clerk\.com(\s|;)/);
    expect(csp).toMatch(/frame-src [^;]*https:\/\/\*\.protect\.clerk\.com(\s|;)/);
    expect(csp).toMatch(/connect-src [^;]*https:\/\/\*\.protect\.clerk\.com:\*/);
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toMatch(/(script|connect|img)-src [^;]*\s\*(\s|;|$)/);
    expect(header(list, "X-Frame-Options")).toBe("DENY");
    expect(header(list, "Strict-Transport-Security")).toContain("max-age=63072000");
    expect(header(list, "Permissions-Policy")).toContain("camera=()");
  });

  it("relaxes only what development needs", () => {
    const list = securityHeaders({ publishableKey: PK, production: false });
    const csp = header(list, "Content-Security-Policy")!;
    expect(csp).toContain("'unsafe-eval'");
    expect(header(list, "Strict-Transport-Security")).toBeUndefined();
  });
});
