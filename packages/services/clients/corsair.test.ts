/**
 * The real Corsair client against the test database (T2.1): our corsair_* tables are
 * the shape Corsair expects, tenants are isolated, and nothing here needs the Hub.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { connectReturnUrl, corsairAuthProblem, createCorsairGateway } from "./corsair";

const gateway = createCorsairGateway({
  kek: randomBytes(32).toString("base64"),
  projectApiKey: "ck_dev_onedesk_unit_tests",
  signingSecret: randomBytes(24).toString("base64"),
});

describe("Corsair client", () => {
  it("reports a new person as not connected to Gmail or Calendar", async () => {
    const status = await gateway.connectionStatus(randomUUID());
    expect(status.gmail).not.toBe("connected");
    expect(status.googlecalendar).not.toBe("connected");
  });

  it("disconnecting an app that was never connected is a no-op", async () => {
    expect(await gateway.disconnect(randomUUID(), "gmail")).toEqual({ disconnected: false });
  });

  it("has no account email before connecting", async () => {
    expect(await gateway.accountEmail(randomUUID(), "googlecalendar")).toBeNull();
  });

  it("sends people back to the web app's return page", () => {
    expect(connectReturnUrl("https://app.onedesk.test/anything")).toBe(
      "https://app.onedesk.test/app/integrations/return",
    );
  });

  it("tells unrelated errors apart from Corsair's auth errors", () => {
    expect(corsairAuthProblem(new Error("boom"))).toBeNull();
  });
});