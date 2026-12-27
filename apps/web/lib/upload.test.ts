import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadAttachment, uploadUrl } from "./upload";

afterEach(() => vi.unstubAllGlobals());

const file = () => new File(["hello"], "नोट.txt", { type: "text/plain" });

describe("uploadUrl", () => {
  it("sits next to the API's /trpc endpoint", () => {
    expect(uploadUrl("http://localhost:8000/trpc")).toBe(
      "http://localhost:8000/uploads/attachments",
    );
    expect(uploadUrl("https://api.onedesk.app/trpc/")).toBe(
      "https://api.onedesk.app/uploads/attachments",
    );
    expect(uploadUrl("")).toBe("/uploads/attachments");
  });
});

describe("uploadAttachment", () => {
  it("sends the bytes with the session token and the encoded name", async () => {
    const fetch = vi.fn(async () =>
      Response.json(
        { id: "u1", filename: "नोट.txt", mimeType: "text/plain", size: 5 },
        { status: 201 },
      ),
    );
    vi.stubGlobal("fetch", fetch);
    const upload = await uploadAttachment(file(), async () => "tok");
    expect(upload.id).toBe("u1");
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).toMatchObject({
      authorization: "Bearer tok",
      "content-type": "text/plain",
      "x-file-name": encodeURIComponent("नोट.txt"),
    });
  });

  it("turns failures into plain words", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 413 })),
    );
    await expect(uploadAttachment(file(), async () => "tok")).rejects.toThrow(
      "“नोट.txt” is over 10 MB.",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ error: { message: "That file is empty." } }, { status: 400 }),
      ),
    );
    await expect(uploadAttachment(file(), async () => "tok")).rejects.toThrow(
      "That file is empty.",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))),
    );
    await expect(uploadAttachment(file(), async () => null)).rejects.toThrow(
      "didn't upload. Check your connection",
    );
  });
});
