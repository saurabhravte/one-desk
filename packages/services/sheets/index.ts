/**
 * Google Sheets (T6.2): find spreadsheets, read a range, add a row (after a confirm).
 * Values go in as RAW, so text that looks like a formula stays text.
 */
import { z } from "zod";
import { type AppClient, arr, str } from "../apps/shared";
import { ValidationError } from "../utils/errors";

export const spreadsheetSchema = z.object({
  id: z.string(),
  name: z.string(),
  modifiedAt: z.string().nullable(),
  url: z.string(),
});
export const sheetsListInputSchema = z.object({ query: z.string().trim().max(200).optional() });
export const sheetsListOutputSchema = z.object({ items: z.array(spreadsheetSchema) });

const idSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{10,200}$/, { message: "That isn't a spreadsheet." });
export const sheetTabsInputSchema = z.object({ spreadsheetId: idSchema });
export const sheetTabsOutputSchema = z.object({ tabs: z.array(z.string()) });

/** Most rows and columns shown at once. */
export const READ_MAX_ROWS = 200;
export const READ_MAX_COLS = 26;

export const sheetReadInputSchema = z.object({
  spreadsheetId: idSchema,
  sheet: z.string().trim().min(1).max(100),
});
export const sheetReadOutputSchema = z.object({
  rows: z.array(z.array(z.string())),
  truncated: z.boolean(),
});

export const appendRowInputSchema = z.object({
  spreadsheetId: idSchema,
  sheet: z.string().trim().min(1).max(100),
  values: z
    .array(z.string().max(5_000))
    .max(READ_MAX_COLS)
    .refine((v) => v.some((c) => c.trim() !== ""), { message: "Fill in at least one cell." }),
});
export const appendRowOutputSchema = z.object({ updatedRange: z.string().nullable() });

/** A sheet name inside an A1 range ('My sheet'!A1:Z200). */
export function a1(sheet: string, range: string): string {
  return `'${sheet.replace(/'/g, "''")}'!${range}`;
}

export const spreadsheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;

export default class SheetsService {
  constructor(private readonly app: AppClient) {}

  async list(userId: string, input: { query?: string | undefined } = {}) {
    const out = await this.app.call(userId, "google_sheets", "spreadsheets.list", {
      pageSize: 25,
      ...(input.query ? { query: input.query } : {}),
    });
    const items = arr(out, "files")
      .map((f) => {
        const id = str(f, "id");
        return id
          ? {
              id,
              name: str(f, "name") ?? "(untitled)",
              modifiedAt: str(f, "modifiedTime"),
              url: spreadsheetUrl(id),
            }
          : null;
      })
      .filter((f) => f !== null);
    return { items };
  }

  async tabs(userId: string, spreadsheetId: string) {
    const out = await this.app.call(userId, "google_sheets", "sheets.listSheetsInSpreadsheet", {
      spreadsheetId,
    });
    const tabs = arr(out, "sheets")
      .map((s) => str(s, "title") ?? str((s as { properties?: unknown }).properties, "title"))
      .filter((t): t is string => !!t);
    return { tabs };
  }

  async read(userId: string, input: z.infer<typeof sheetReadInputSchema>) {
    const out = await this.app.call(userId, "google_sheets", "values.get", {
      spreadsheetId: input.spreadsheetId,
      range: a1(input.sheet, `A1:Z${READ_MAX_ROWS + 1}`),
    });
    const all = arr(out, "values").map((row) =>
      (Array.isArray(row) ? row : [])
        .slice(0, READ_MAX_COLS)
        .map((c) => (c == null ? "" : String(c))),
    );
    return { rows: all.slice(0, READ_MAX_ROWS), truncated: all.length > READ_MAX_ROWS };
  }

  /** The endpoint and arguments for adding a row (shared with the assistant's proposal). */
  appendCall(input: z.infer<typeof appendRowInputSchema>) {
    return {
      endpoint: "values.append",
      args: {
        spreadsheetId: input.spreadsheetId,
        range: a1(input.sheet, "A1"),
        values: [input.values],
        valueInputOption: "RAW",
        insertDataOption: "INSERT_ROWS",
      },
    };
  }

  /** People's own "Add row" (after the confirm dialog). */
  async appendRow(userId: string, input: z.infer<typeof appendRowInputSchema>) {
    if (!input.values.some((v) => v.trim())) {
      throw new ValidationError("empty row", "Fill in at least one cell.");
    }
    const { endpoint, args } = this.appendCall(input);
    const out = await this.app.call(userId, "google_sheets", endpoint, args);
    const updatedRange = str((out as { updates?: unknown })?.updates, "updatedRange");
    await this.app.record(userId, {
      provider: "google_sheets",
      operation: "append_row",
      source: "user",
      summary: `Added a row to the sheet “${input.sheet}”`,
      entityId: input.spreadsheetId,
    });
    return { updatedRange };
  }
}
