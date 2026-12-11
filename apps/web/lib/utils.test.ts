import { describe, expect, it } from "vitest";
import { cn, TYPE_SCALE } from "./utils";

describe("cn", () => {
  it.each(TYPE_SCALE)("keeps a text colour next to text-%s", (size) => {
    expect(cn("text-primary-foreground", `text-${size}`)).toBe(
      `text-primary-foreground text-${size}`,
    );
    expect(cn(`text-${size}`, "text-muted-foreground")).toBe(`text-${size} text-muted-foreground`);
  });

  it("still lets a later size replace an earlier one", () => {
    expect(cn("text-sm", "text-button")).toBe("text-button");
    expect(cn("text-body", "text-meta")).toBe("text-meta");
  });

  it("still lets a later colour replace an earlier one", () => {
    expect(cn("text-foreground", "text-primary")).toBe("text-primary");
  });
});
