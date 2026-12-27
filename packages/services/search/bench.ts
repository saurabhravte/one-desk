/**
 * Search benchmark (T8.8): `pnpm --filter @repo/services bench:search`.
 * Creates a throwaway person with 50,000 emails (and a vector for each), runs 40
 * searches by words and meaning together (Gmail is left out: it's the network), prints
 * the 50th and 95th percentile, and deletes the person again. Uses the database in .env;
 * run it against a development database only.
 */
import { performance } from "node:perf_hooks";
import { eq, systemDb } from "@repo/database";
import {
  connectedAccountsTable,
  embeddingsTable,
  emailsTable,
  usersTable,
  userSettingsTable,
} from "@repo/database/schema";
import EmbeddingsService from "./embeddings";
import SearchService from "./index";
import { searchInputSchema } from "./model";

const COUNT = Number(process.env.BENCH_EMAILS ?? 50_000);
const QUERIES = 40;
const DIMS = 1536;
const CLUSTERS = 64;
const WORDS = (
  "invoice budget meeting launch report contract travel hiring design review payment " +
  "roadmap customer feedback lunch offsite security update release planning quarter " +
  "renewal proposal schedule interview onboarding receipt shipping order support bug"
).split(" ");

let seed = 42;
const rand = () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
  return seed / 2 ** 31;
};
const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)]!;

const centroids = Array.from({ length: CLUSTERS }, () =>
  Array.from({ length: DIMS }, () => rand() - 0.5),
);
function near(c: number[]): number[] {
  return c.map((x) => x + (rand() - 0.5) * 0.2);
}

async function main() {
  const [user] = await systemDb
    .insert(usersTable)
    .values({ clerkId: `bench_${Date.now()}`, email: "bench@example.test" })
    .returning();
  const userId = user!.id;
  await systemDb.insert(userSettingsTable).values({ userId });
  const [account] = await systemDb
    .insert(connectedAccountsTable)
    .values({ userId, provider: "gmail", status: "connected" })
    .returning();
  try {
    const t0 = performance.now();
    for (let i = 0; i < COUNT; i += 500) {
      const batch = Array.from({ length: Math.min(500, COUNT - i) }, (_, j) => {
        const n = i + j;
        return {
          userId,
          connectedAccountId: account!.id,
          externalId: `bench-${n}`,
          threadId: `bench-t-${Math.floor(n / 3)}`,
          subject: `${pick(WORDS)} ${pick(WORDS)} ${pick(WORDS)} #${n}`,
          fromName: `Sender ${n % 997}`,
          fromEmail: `sender${n % 997}@example.test`,
          snippet: Array.from({ length: 12 }, () => pick(WORDS)).join(" "),
          receivedAt: new Date(Date.now() - n * 60_000),
          isUnread: n % 5 === 0,
          hasAttachments: n % 7 === 0,
        };
      });
      const rows = await systemDb
        .insert(emailsTable)
        .values(batch)
        .returning({ id: emailsTable.id });
      await systemDb.insert(embeddingsTable).values(
        rows.map((r) => ({
          userId,
          emailId: r.id,
          model: "bench",
          contentHash: "bench",
          embedding: near(pick(centroids)),
        })),
      );
    }
    await systemDb.execute("ANALYZE emails; ANALYZE embeddings;" as never);
    console.log(
      `Inserted ${COUNT} emails with vectors in ${Math.round(performance.now() - t0)} ms`,
    );

    const search = new SearchService(
      {
        embedQuery: async () => ({ vector: near(pick(centroids)), model: "bench" }),
      } as Pick<EmbeddingsService, "embedQuery">,
      () => null,
    );
    const times: number[] = [];
    for (let q = 0; q < QUERIES; q++) {
      const input = searchInputSchema.parse({
        text: `${pick(WORDS)} ${q % 3 === 0 ? pick(WORDS) : ""}`.trim(),
        ...(q % 4 === 0 ? { unread: true } : {}),
        ...(q % 6 === 0 ? { after: "2026-01-01" } : {}),
        scope: "mail",
      });
      const t = performance.now();
      await search.search(userId, input);
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    const pct = (p: number) =>
      Math.round(times[Math.min(times.length - 1, Math.floor(p * times.length))]!);
    console.log(
      `Search over ${COUNT} emails (words + meaning, ${QUERIES} queries): p50 ${pct(0.5)} ms, p95 ${pct(0.95)} ms, max ${Math.round(times.at(-1)!)} ms`,
    );
  } finally {
    await systemDb.delete(usersTable).where(eq(usersTable.id, userId));
  }
  process.exit(0);
}

void main();
