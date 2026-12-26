/**
 * Google Drive (T6.1): recent files and search, opened in Drive. Read-only.
 */
import { z } from "zod";
import { type AppClient, arr, driveQuoted, str } from "../apps/shared";

export const driveFileSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(["doc", "sheet", "slides", "pdf", "folder", "image", "file"]),
  modifiedAt: z.string().nullable(),
  url: z.string().nullable(),
  owner: z.string().nullable(),
});
export type DriveFile = z.infer<typeof driveFileSchema>;

export const driveListInputSchema = z.object({
  query: z.string().trim().max(200).optional(),
  pageToken: z.string().max(500).optional(),
});
export const driveListOutputSchema = z.object({
  items: z.array(driveFileSchema),
  nextPageToken: z.string().nullable(),
});

const KIND: [RegExp, DriveFile["kind"]][] = [
  [/document$/, "doc"],
  [/spreadsheet$/, "sheet"],
  [/presentation$/, "slides"],
  [/pdf$/, "pdf"],
  [/folder$/, "folder"],
  [/^image\//, "image"],
];

export function toDriveFile(f: unknown): DriveFile | null {
  const id = str(f, "id");
  if (!id) return null;
  const mime = str(f, "mimeType") ?? "";
  const owners = arr(f, "owners");
  const url = str(f, "webViewLink");
  return {
    id,
    name: str(f, "name") ?? "(untitled)",
    kind: KIND.find(([re]) => re.test(mime))?.[1] ?? "file",
    modifiedAt: str(f, "modifiedTime"),
    url: url?.startsWith("https://") ? url : null,
    owner: owners[0] ? str(owners[0], "displayName") : null,
  };
}

const FIELDS = "nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink,owners(displayName))";

export default class DriveService {
  constructor(private readonly app: AppClient) { }

  /** Newest first; with `query`, files whose name or text contains it. */
  async list(
    userId: string,
    input: z.infer<typeof driveListInputSchema> = {},
  ): Promise<z.infer<typeof driveListOutputSchema>> {
    const q = input.query
      ? `trashed = false and fullText contains ${driveQuoted(input.query)}`
      : "trashed = false";
    const out = await this.app.call(userId, "google_drive", "files.list", {
      q,
      pageSize: 25,
      fields: FIELDS,
      ...(input.query ? {} : { orderBy: "modifiedTime desc" }),
      ...(input.pageToken ? { pageToken: input.pageToken } : {}),
    });
    return {
      items: arr(out, "files")
        .map(toDriveFile)
        .filter((f): f is DriveFile => f !== null),
      nextPageToken: str(out, "nextPageToken"),
    };
  }
}