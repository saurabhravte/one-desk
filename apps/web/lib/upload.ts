import type { RouterOutputs } from "@repo/trpc/client";
import { env } from "~/env.js";
import type { GetToken } from "~/trpc/auth-link";

export type Upload = RouterOutputs["gmail"]["openDraft"]["attachments"][number];

/** Attachments per email, all together, and per file (D85; the API enforces it too). */
export const ATTACHMENTS_MAX_BYTES = 10 * 1024 * 1024;

/** The API's upload route, next to its /trpc endpoint (or same-origin when unset). */
export function uploadUrl(apiUrl: string | undefined = env.NEXT_PUBLIC_API_URL): string {
  if (!apiUrl) return "/uploads/attachments";
  const url = new URL(apiUrl);
  url.pathname = url.pathname.replace(/\/trpc\/?$/, "") + "/uploads/attachments";
  url.search = "";
  return url.toString();
}

/** Sends one file's bytes to the API (D85). Throws an Error with plain words on failure. */
export async function uploadAttachment(file: File, getToken: GetToken): Promise<Upload> {
  const token = await getToken();
  let res: Response;
  try {
    res = await fetch(uploadUrl(), {
      method: "POST",
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        "content-type": file.type || "application/octet-stream",
        "x-file-name": encodeURIComponent(file.name),
      },
      body: file,
    });
  } catch {
    throw new Error(`“${file.name}” didn't upload. Check your connection and try again.`);
  }
  if (res.ok) return (await res.json()) as Upload;
  if (res.status === 413) throw new Error(`“${file.name}” is over 10 MB.`);
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  throw new Error(body?.error?.message ?? `“${file.name}” didn't upload. Try again.`);
}
