/**
 * Undo from the History page (T7.1). Runs the inverse recorded with the entry
 * (`undo_payload`, see `undoPlanSchema`) through the owning service, so the change reaches
 * Gmail or Google Calendar and is itself recorded. The entry is claimed first
 * (`undone_at`), so a double click can't undo twice; if the inverse fails the claim is
 * released and the person can try again.
 */
import { and, eq, isNull } from "@repo/database";
import { historyLogTable } from "@repo/database/schema";
import type CalendarService from "../calendar";
import type GmailService from "../gmail";
import type SettingsService from "../settings";
import { withUserTx } from "../utils/db-context";
import { ConflictError, NotFoundError, ValidationError } from "../utils/errors";
import { canUndo } from "./index";
import { undoPlanSchema, type UndoPlan } from "./model";

type Gmail = Pick<
  GmailService,
  "archive" | "unarchive" | "trash" | "restore" | "markRead" | "star" | "setLabel"
>;
type Calendar = Pick<CalendarService, "deleteEvent">;
type SettingsRestore = Pick<SettingsService, "restore">;

class HistoryUndoService {
  constructor(
    private readonly gmail: Gmail,
    private readonly calendar: Calendar,
    private readonly settings: SettingsRestore,
  ) { }

  async undo(userId: string, id: string): Promise<{ message: string }> {
    const t = historyLogTable;
    const row = await withUserTx(userId, async (tx) => {
      const [found] = await tx
        .select()
        .from(t)
        .where(and(eq(t.id, id), eq(t.userId, userId)));
      return found;
    });
    if (!row) throw new NotFoundError("history entry");
    if (row.undoneAt) throw new ConflictError("already undone", "That was already undone.");
    if (!canUndo(row)) {
      throw new ValidationError("not undoable", "This one can't be undone from History.");
    }
    const plan = undoPlanSchema.parse(row.undoPayload);

    const claimed = await withUserTx(userId, (tx) =>
      tx
        .update(t)
        .set({ undoneAt: new Date() })
        .where(and(eq(t.id, id), eq(t.userId, userId), isNull(t.undoneAt)))
        .returning({ id: t.id }),
    );
    if (claimed.length === 0) {
      throw new ConflictError("already undone", "That was already undone.");
    }
    try {
      await this.run(userId, plan);
    } catch (error) {
      await withUserTx(userId, (tx) =>
        tx
          .update(t)
          .set({ undoneAt: null })
          .where(and(eq(t.id, id), eq(t.userId, userId))),
      );
      throw error;
    }
    return { message: `Undone: ${row.summary}` };
  }

  private async run(userId: string, plan: UndoPlan): Promise<void> {
    switch (plan.inverse) {
      case "archive":
        await this.gmail.archive(userId, plan.threadIds);
        return;
      case "unarchive":
        await this.gmail.unarchive(userId, plan.threadIds);
        return;
      case "trash":
        await this.gmail.trash(userId, plan.threadIds);
        return;
      case "restore":
        await this.gmail.restore(userId, plan.threadIds);
        return;
      case "markRead":
      case "markUnread":
        await this.gmail.markRead(userId, plan.threadIds, plan.inverse === "markRead");
        return;
      case "star":
      case "unstar":
        await this.gmail.star(userId, plan.threadIds, plan.inverse === "star");
        return;
      case "labelOn":
      case "labelOff":
        await this.gmail.setLabel(userId, plan.threadIds, plan.labelId, plan.inverse === "labelOn");
        return;
      case "deleteEvent":
        await this.calendar.deleteEvent(userId, plan.eventId);
        return;
      case "restoreSettings":
        await this.settings.restore(userId, plan.previous);
        return;
    }
  }
}

export default HistoryUndoService;