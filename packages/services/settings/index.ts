/**
 * SettingsService (T7.5): the person's preferences in `user_settings`. Every change is
 * recorded in History with the previous values, so History's Undo can put them back.
 * Choosing a time zone by hand stops the browser's automatic one (D64).
 */
import { eq } from "@repo/database";
import { userSettingsTable } from "@repo/database/schema";
import type HistoryService from "../history";
import { withUserTx } from "../utils/db-context";
import { canonicalTimeZone } from "../utils/dates";
import { NotFoundError } from "../utils/errors";
import { SETTING_NAMES, settingsUpdateSchema, type Settings, type SettingsUpdate } from "./model";

type Row = typeof userSettingsTable.$inferSelect;

function toSettings(row: Row): Settings {
  return {
    theme: row.theme,
    defaultCalendarView: row.defaultCalendarView,
    weekStartsOn: row.weekStartsOn,
    timeZone: row.timezone,
    timeZoneAuto: row.timezoneAuto,
    undoSendSeconds: row.undoSendSeconds,
    shortcutsEnabled: row.shortcutsEnabled,
  };
}

function listWords(words: string[]): string {
  const unique = [...new Set(words)];
  return unique.length <= 1
    ? (unique[0] ?? "")
    : `${unique.slice(0, -1).join(", ")} and ${unique.at(-1)}`;
}

class SettingsService {
  constructor(private readonly history: HistoryService) {}

  async get(userId: string): Promise<Settings> {
    return withUserTx(userId, async (tx) => {
      const [row] = await tx
        .select()
        .from(userSettingsTable)
        .where(eq(userSettingsTable.userId, userId));
      if (!row) throw new NotFoundError("settings");
      return toSettings(row);
    });
  }

  async update(userId: string, patch: SettingsUpdate): Promise<Settings> {
    const change = settingsUpdateSchema.parse(patch);
    return withUserTx(userId, async (tx) => {
      const [before] = await tx
        .select()
        .from(userSettingsTable)
        .where(eq(userSettingsTable.userId, userId))
        .for("update");
      if (!before) throw new NotFoundError("settings");
      const old = toSettings(before);
      // A zone picked by hand switches the automatic one off; "automatic" keeps the zone
      // until the browser next reports one.
      if (change.timeZone !== undefined && change.timeZoneAuto === undefined) {
        change.timeZoneAuto = false;
      }
      const changed = (Object.keys(change) as (keyof Settings)[]).filter(
        (k) => change[k] !== old[k],
      );
      if (changed.length === 0) return old;
      const [row] = await tx
        .update(userSettingsTable)
        .set({
          ...(change.theme !== undefined ? { theme: change.theme } : {}),
          ...(change.defaultCalendarView !== undefined
            ? { defaultCalendarView: change.defaultCalendarView }
            : {}),
          ...(change.weekStartsOn !== undefined ? { weekStartsOn: change.weekStartsOn } : {}),
          ...(change.timeZone !== undefined
            ? { timezone: canonicalTimeZone(change.timeZone) }
            : {}),
          ...(change.timeZoneAuto !== undefined ? { timezoneAuto: change.timeZoneAuto } : {}),
          ...(change.undoSendSeconds !== undefined
            ? { undoSendSeconds: change.undoSendSeconds }
            : {}),
          ...(change.shortcutsEnabled !== undefined
            ? { shortcutsEnabled: change.shortcutsEnabled }
            : {}),
        })
        .where(eq(userSettingsTable.userId, userId))
        .returning();
      if (!row) throw new NotFoundError("settings");
      await this.history.log(tx, userId, {
        action: "settings_changed",
        source: "user",
        summary: `Changed settings: ${listWords(changed.map((k) => SETTING_NAMES[k]))}`,
        entityType: "settings",
        metadata: { fields: changed.length },
        undoable: true,
        undoPayload: {
          inverse: "restoreSettings",
          previous: Object.fromEntries(changed.map((k) => [k, old[k]])),
        },
      });
      return toSettings(row);
    });
  }

  /** History's Undo: puts back the values a change replaced (recorded as a new change). */
  async restore(userId: string, previous: Record<string, string | number | boolean>) {
    const allowed = Object.fromEntries(
      Object.entries(previous).filter(([k]) => k in SETTING_NAMES),
    ) as SettingsUpdate;
    await this.update(userId, allowed);
  }
}

export default SettingsService;
