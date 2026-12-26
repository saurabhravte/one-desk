/**
 * Slack (T6.5): channels, recent messages, post a message (after a confirm).
 * Slack answers `ok: false` with a code instead of failing: those become plain words.
 */
import { z } from "zod";
import { type AppClient, arr, obj, str } from "../apps/shared";
import { UpstreamError, ValidationError } from "../utils/errors";

const channelId = z
  .string()
  .regex(/^[CGD][A-Z0-9]{6,20}$/, { message: "That isn't a Slack channel." });

export const slackChannelsOutputSchema = z.object({
  items: z.array(
    z.object({ id: z.string(), name: z.string(), isPrivate: z.boolean(), isMember: z.boolean() }),
  ),
});
export const slackHistoryInputSchema = z.object({ channel: channelId });
export const slackHistoryOutputSchema = z.object({
  items: z.array(
    z.object({ ts: z.string(), text: z.string(), author: z.string(), at: z.string().nullable() }),
  ),
});
export const slackPostInputSchema = z.object({
  channel: channelId,
  text: z
    .string()
    .max(4_000)
    .refine((t) => t.trim().length > 0, { message: "Write a message first." }),
});
export const slackPostOutputSchema = z.object({ ts: z.string() });

const SLACK_ERRORS: Record<string, string> = {
  not_in_channel: "Join that channel in Slack first.",
  channel_not_found: "That channel isn't there any more.",
  is_archived: "That channel is archived.",
  msg_too_long: "That message is too long for Slack.",
  restricted_action: "Your Slack workspace doesn't allow that.",
};

/** Slack's `ok: false` answers, in plain words. */
export function slackOk<T>(out: T): T {
  if (out && typeof out === "object" && (out as { ok?: unknown }).ok === false) {
    const code = str(out, "error") ?? "unknown";
    const words = SLACK_ERRORS[code];
    if (words) throw new ValidationError(`slack ${code}`, words);
    throw new UpstreamError("Slack");
  }
  return out;
}

export default class SlackService {
  constructor(private readonly app: AppClient) { }

  async channels(userId: string) {
    const out = slackOk(
      await this.app.call(userId, "slack", "channels.list", {
        exclude_archived: true,
        types: "public_channel,private_channel",
        limit: 200,
      }),
    );
    const items = arr(out, "channels")
      .map((c) => {
        const id = str(c, "id");
        if (!id) return null;
        const o = c as Record<string, unknown>;
        return {
          id,
          name: str(c, "name") ?? id,
          isPrivate: o.is_private === true,
          isMember: o.is_member === true,
        };
      })
      .filter((c) => c !== null)
      .sort((a, b) => Number(b.isMember) - Number(a.isMember) || a.name.localeCompare(b.name));
    return { items };
  }

  async history(userId: string, channel: string) {
    const out = slackOk(
      await this.app.call(userId, "slack", "channels.getHistory", { channel, limit: 30 }),
    );
    const messages = arr(out, "messages");
    // People's names, looked up once each (at most 15 a time).
    const ids = [
      ...new Set(messages.map((m) => str(m, "user")).filter((u): u is string => !!u)),
    ].slice(0, 15);
    const names = new Map<string, string>();
    for (const id of ids) {
      try {
        const u = slackOk(await this.app.call(userId, "slack", "users.get", { user: id }));
        const user = obj(u, "user");
        const profile = obj(user, "profile");
        names.set(
          id,
          str(profile, "display_name") || str(profile, "real_name") || str(user, "name") || id,
        );
      } catch {
        names.set(id, "Someone");
      }
    }
    return {
      items: messages
        .map((m) => {
          const ts = str(m, "ts");
          if (!ts) return null;
          const user = str(m, "user");
          return {
            ts,
            text: str(m, "text") ?? "",
            author: user ? (names.get(user) ?? "Someone") : (str(m, "username") ?? "App"),
            at: Number.isFinite(Number(ts)) ? new Date(Number(ts) * 1000).toISOString() : null,
          };
        })
        .filter((m) => m !== null),
    };
  }

  postCall(input: z.infer<typeof slackPostInputSchema>) {
    return { endpoint: "messages.post", args: { channel: input.channel, text: input.text } };
  }

  async post(userId: string, input: z.infer<typeof slackPostInputSchema>) {
    const { endpoint, args } = this.postCall(input);
    const out = slackOk(await this.app.call(userId, "slack", endpoint, args));
    const ts = str(out, "ts") ?? "";
    await this.app.record(userId, {
      provider: "slack",
      operation: "post_message",
      source: "user",
      summary: "Posted a message in Slack",
      entityId: input.channel,
    });
    return { ts };
  }
}