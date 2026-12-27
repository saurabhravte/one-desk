/**
 * The real Corsair client against the test database (T2.1): our corsair_* tables are
 * the shape Corsair expects, tenants are isolated, and nothing here needs the Hub.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { FILE_OUTPUT_MAX_BYTES, toFileOutput } from "corsair/http";
import { testDatabaseUrls, truncateAppTables } from "@repo/database/testing";
import {
  connectReturnUrl,
  corsairAuthProblem,
  createCorsairClients,
  createCorsairGateway,
  fileBytes,
  heldApprovalToken,
  installAttachmentSink,
  runAsAgent,
} from "./corsair";

// Start from empty Corsair tables: another file may have left a bare integration row
// (no key), and Corsair would then refuse to set Gmail up here.
beforeAll(async () => {
  await truncateAppTables(testDatabaseUrls(process.env.TEST_DB ?? "onedesk_test_services").admin);
});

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

describe("permissions (D80, D83)", () => {
  it("lets a person discard a draft, but blocks the assistant from doing it", async () => {
    const tenant = randomUUID();
    // As the person: allowed, so Corsair goes to Gmail and stops only at the missing grant.
    const asPerson = await gateway.gmail.deleteDraft(tenant, "r123").then(
      () => "called",
      (error: unknown) => (corsairAuthProblem(error) ? "reached Gmail" : String(error)),
    );
    expect(asPerson).toBe("reached Gmail");
    // As the assistant: Corsair refuses before any Gmail call (no auth error at all).
    const asAgent = await runAsAgent(() => gateway.gmail.deleteDraft(tenant, "r123")).then(
      () => "blocked quietly",
      (error: unknown) =>
        corsairAuthProblem(error) ? "reached Gmail" : `blocked: ${String(error)}`,
    );
    expect(asAgent).not.toBe("reached Gmail");
  });

  it("lets a person delete an event, but blocks the assistant from doing it (D89)", async () => {
    const tenant = randomUUID();
    const asPerson = await gateway.calendar
      .deleteEvent(tenant, "evt1", { sendUpdates: "none" })
      .then(
        () => "called",
        (error: unknown) => (corsairAuthProblem(error) ? "reached Google" : String(error)),
      );
    expect(asPerson).toBe("reached Google");
    const asAgent = await runAsAgent(() =>
      gateway.calendar.deleteEvent(tenant, "evt1", { sendUpdates: "none" }),
    ).then(
      () => "blocked quietly",
      (error: unknown) =>
        corsairAuthProblem(error) ? "reached Google" : `blocked: ${String(error)}`,
    );
    expect(asAgent).not.toBe("reached Google");
  });
});

describe("the assistant's writes are held for approval (D94)", () => {
  const real = createCorsairClients({
    kek: randomBytes(32).toString("base64"),
    projectApiKey: "ck_dev_onedesk_unit_tests",
    signingSecret: randomBytes(24).toString("base64"),
  });

  async function heldSend(tenant: string) {
    const error = await runAsAgent(() => real.gateway.gmail.sendDraft(tenant, "r1")).then(
      () => null,
      (e: unknown) => e,
    );
    return heldApprovalToken(error);
  }

  it("holds a send as a pending record named by our review link, before any Gmail call", async () => {
    const tenant = randomUUID();
    const token = await heldSend(tenant);
    expect(token).toMatch(/^[A-Za-z0-9_-]{16,}$/);
    const held = await real.approvals.find(tenant, token!);
    expect(held).toMatchObject({ plugin: "gmail", endpoint: "drafts.send", status: "pending" });
    expect(held!.expiresAt.getTime()).toBeGreaterThan(Date.now());
    // Someone else can't see, approve or run it.
    expect(await real.approvals.find(randomUUID(), token!)).toBeNull();
    expect(await real.approvals.decide(randomUUID(), token!, "approved")).toBe(false);
    await expect(real.approvals.execute(randomUUID(), token!)).rejects.toThrow("isn't approved");
  });

  it("runs only after approval, and only once a decision is made", async () => {
    const tenant = randomUUID();
    const token = (await heldSend(tenant))!;
    // Not approved yet: refuses.
    await expect(real.approvals.execute(tenant, token)).rejects.toThrow("isn't approved");
    expect(await real.approvals.decide(tenant, token, "approved")).toBe(true);
    expect(await real.approvals.decide(tenant, token, "denied")).toBe(false);
    // Approved: Corsair calls Gmail with the stored draft id (and stops at the missing grant).
    const ran = await real.approvals.execute(tenant, token).then(
      () => "ran",
      (e: unknown) =>
        corsairAuthProblem(e) || /held action failed/.test(String(e)) ? "reached Gmail" : String(e),
    );
    expect(ran).toBe("reached Gmail");
  });

  it("can be cancelled, and a cancelled record never runs", async () => {
    const tenant = randomUUID();
    const token = (await heldSend(tenant))!;
    expect(await real.approvals.decide(tenant, token, "denied")).toBe(true);
    expect((await real.approvals.find(tenant, token))?.status).toBe("denied");
    await expect(real.approvals.execute(tenant, token)).rejects.toThrow("isn't approved");
  });
});

describe("attachments over Corsair's inline limit", () => {
  it("come back whole, small or large, binary or text", () => {
    installAttachmentSink();
    const big = randomBytes(FILE_OUTPUT_MAX_BYTES + 1000);
    const bigOut = toFileOutput(big, "application/pdf", { filename: "big.pdf" });
    expect(bigOut.contentBase64).toBeUndefined();
    expect(fileBytes(bigOut).data.equals(big)).toBe(true);
    // Each sunk file is handed out once.
    expect(() => fileBytes(bigOut)).toThrow("wasn't available");

    const small = randomBytes(100);
    expect(fileBytes(toFileOutput(small, "application/octet-stream")).data.equals(small)).toBe(
      true,
    );
    const csv = Buffer.from("a,b\n1,2\n", "utf8");
    expect(fileBytes(toFileOutput(csv, "text/csv", { filename: "x.csv" })).data.equals(csv)).toBe(
      true,
    );
  });
});
