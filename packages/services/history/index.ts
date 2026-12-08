/**
 * HistoryService: the log of everything done through the app (ARCHITECTURE §11).
 * `log` is always called with the transaction of the action it records, so the
 * action and its history row commit or roll back together.
 * List / stats / undo arrive in T7.1.
 */
import type { Tx } from "@repo/database";
import { historyLogTable } from "@repo/database/schema";
import { redact } from "../utils/redact";
import { historyEntrySchema, type HistoryEntry } from "./model";

class HistoryService {
  async log(tx: Tx, userId: string, entry: HistoryEntry): Promise<{ id: string }> {
    const e = historyEntrySchema.parse(entry);
    const [row] = await tx
      .insert(historyLogTable)
      .values({
        userId,
        action: e.action,
        source: e.source,
        summary: e.summary,
        entityType: e.entityType,
        entityId: e.entityId,
        metadata: redact(e.metadata ?? {}),
        undoable: e.undoable ?? false,
        undoPayload: e.undoPayload,
        agentSessionId: e.agentSessionId,
      })
      .returning({ id: historyLogTable.id });
    if (!row) throw new Error("history insert returned no row");
    return row;
  }
}

export default HistoryService;
