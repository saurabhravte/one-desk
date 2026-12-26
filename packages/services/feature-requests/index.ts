/**
 * FeatureRequestsService (T7.3, T7.4): ideas and problems everyone can see and vote on.
 * Reads and writes run as the person (RLS: everyone reads requests; each person adds
 * their own and sees only their own votes). `vote_count` is kept by a database trigger,
 * so it stays right when an account and its votes are deleted. Only admins change a
 * request's status, through the system role after the admin check in the router.
 */
import { and, desc, eq, getTableColumns, sql, systemDb } from "@repo/database";
import { featureRequestsTable, featureVotesTable, usersTable } from "@repo/database/schema";
import type HistoryService from "../history";
import { withUserTx } from "../utils/db-context";
import { NotFoundError } from "../utils/errors";
import type { FeatureRequest, RequestCreateInput } from "./model";

const r = featureRequestsTable;
const v = featureVotesTable;

/** "Priya S." from the person's own row (nothing else about them is shown). */
export function authorLabel(firstName: string | null, lastName: string | null): string | null {
  const first = firstName?.trim();
  if (!first) return null;
  const initial = lastName?.trim().charAt(0);
  return initial ? `${first} ${initial.toUpperCase()}.` : first;
}

type Row = typeof featureRequestsTable.$inferSelect & { voted: boolean };

function toRequest(row: Row, userId: string): FeatureRequest {
  const mine = row.userId === userId;
  return {
    id: row.id,
    title: row.title,
    details: row.details,
    type: row.type,
    status: row.status,
    votes: row.voteCount,
    author: mine ? "You" : row.userId === null ? "Former user" : (row.authorLabel ?? "Someone"),
    mine,
    voted: row.voted,
    createdAt: row.createdAt.toISOString(),
  };
}

class FeatureRequestsService {
  constructor(private readonly history: HistoryService) { }

  async list(
    userId: string,
    input: { sort: "top" | "new"; status?: FeatureRequest["status"] | undefined; limit: number },
  ): Promise<{ items: FeatureRequest[]; hasMore: boolean }> {
    return withUserTx(userId, async (tx) => {
      const rows = await tx
        .select({ ...getTableColumns(r), voted: sql<boolean>`(${v.userId} IS NOT NULL)` })
        .from(r)
        .leftJoin(v, and(eq(v.requestId, r.id), eq(v.userId, userId)))
        .where(input.status ? eq(r.status, input.status) : undefined)
        .orderBy(
          ...(input.sort === "top"
            ? [desc(r.voteCount), desc(r.createdAt), desc(r.id)]
            : [desc(r.createdAt), desc(r.id)]),
        )
        .limit(input.limit + 1);
      return {
        items: rows.slice(0, input.limit).map((row) => toRequest(row, userId)),
        hasMore: rows.length > input.limit,
      };
    });
  }

  async create(userId: string, input: RequestCreateInput): Promise<FeatureRequest> {
    return withUserTx(userId, async (tx) => {
      const [me] = await tx
        .select({ firstName: usersTable.firstName, lastName: usersTable.lastName })
        .from(usersTable)
        .where(eq(usersTable.id, userId));
      const [row] = await tx
        .insert(r)
        .values({
          userId,
          authorLabel: authorLabel(me?.firstName ?? null, me?.lastName ?? null),
          title: input.title,
          details: input.details,
          type: input.type,
        })
        .returning();
      if (!row) throw new Error("feature request insert returned no row");
      await this.history.log(tx, userId, {
        action: "feature_requested",
        source: "user",
        summary: `Suggested “${input.title.slice(0, 80)}”`,
        entityType: "feature_request",
        entityId: row.id,
      });
      return toRequest({ ...row, voted: false }, userId);
    });
  }

  /** Adds or removes the person's vote; doing it twice changes nothing. */
  async vote(userId: string, id: string, on: boolean): Promise<{ votes: number; voted: boolean }> {
    return withUserTx(userId, async (tx) => {
      const [exists] = await tx.select({ id: r.id }).from(r).where(eq(r.id, id));
      if (!exists) throw new NotFoundError("feature request");
      if (on) {
        await tx.insert(v).values({ requestId: id, userId }).onConflictDoNothing();
      } else {
        await tx.delete(v).where(and(eq(v.requestId, id), eq(v.userId, userId)));
      }
      const [after] = await tx.select({ votes: r.voteCount }).from(r).where(eq(r.id, id));
      return { votes: after?.votes ?? 0, voted: on };
    });
  }

  /** Admins only (checked by `adminProcedure`): open → planned → in progress → done / declined. */
  async setStatus(id: string, status: FeatureRequest["status"]): Promise<{ ok: true }> {
    const updated = await systemDb
      .update(r)
      .set({ status })
      .where(eq(r.id, id))
      .returning({ id: r.id });
    if (updated.length === 0) throw new NotFoundError("feature request");
    return { ok: true };
  }
}

export default FeatureRequestsService;