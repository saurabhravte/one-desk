/**
 * Google Meet (T6.4): a new meeting link, and recent meetings.
 */
import { z } from "zod";
import { type AppClient, arr, str } from "../apps/shared";

export const meetCreateOutputSchema = z.object({ url: z.string(), code: z.string().nullable() });
export const meetRecentOutputSchema = z.object({
  items: z.array(
    z.object({ id: z.string(), startedAt: z.string().nullable(), endedAt: z.string().nullable() }),
  ),
});

export default class MeetService {
  constructor(private readonly app: AppClient) { }

  createCall() {
    return { endpoint: "spaces.create", args: {} };
  }

  async create(userId: string) {
    const { endpoint, args } = this.createCall();
    const out = await this.app.call(userId, "google_meet", endpoint, args);
    const result = meetLink(out);
    await this.app.record(userId, {
      provider: "google_meet",
      operation: "create_space",
      source: "user",
      summary: "Made a Google Meet link",
    });
    return result;
  }

  async recent(userId: string) {
    const out = await this.app.call(userId, "google_meet", "conferenceRecords.list", {
      pageSize: 10,
    });
    return {
      items: arr(out, "conferenceRecords")
        .map((r) => {
          const id = str(r, "name");
          return id ? { id, startedAt: str(r, "startTime"), endedAt: str(r, "endTime") } : null;
        })
        .filter((r) => r !== null),
    };
  }
}

/** The link from spaces.create (only https meet.google.com links are passed on). */
export function meetLink(out: unknown): { url: string; code: string | null } {
  const url = str(out, "meetingUri") ?? "";
  if (!/^https:\/\/meet\.google\.com\//.test(url)) throw new Error("meeting link missing");
  return { url, code: str(out, "meetingCode") };
}