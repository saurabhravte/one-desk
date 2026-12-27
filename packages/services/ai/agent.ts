/**
 * The assistant (T5.4–T5.6, T5.9; ARCHITECTURE §9.3, D94–D95).
 *
 * One turn: the person's message → up to MAX_STEPS model steps. Each step is JSON
 * (answer / question / one tool). Reading tools run at once and their results go back
 * to the model as untrusted data. `draft_email` and `create_event` never run: OneDesk
 * makes the write as the assistant (`runAsAgent`, Corsair strict mode), Corsair holds it
 * in `corsair_permissions`, and the chat shows a preview card. Only when the person
 * approves and confirms does OneDesk mark the record approved and run it with Corsair's
 * `executePermission`, exactly as previewed.
 *
 * Questions are limited (D18): after AI_MAX_FOLLOWUPS questions without an action, the
 * model is told it may not ask again and must act or explain what's missing.
 */
import { and, desc, eq, sql } from "@repo/database";
import {
  agentMessagesTable,
  agentSessionsTable,
  connectedAccountsTable,
  emailsTable,
  historyLogTable,
  userSettingsTable,
  type AgentActionStatus,
} from "@repo/database/schema";
import { logger } from "@repo/logger";
import type CalendarService from "../calendar";
import type { CalendarApiEvent } from "../clients/corsair";
import {
  getApprovals,
  getCorsair,
  heldApprovalToken,
  runAsAgent,
  type ApprovalGateway,
  type CorsairGateway,
} from "../clients/corsair";
import type { LlmClient, LlmMessage } from "../clients/llm";
import { env } from "../env";
import type GmailService from "../gmail";
import type ComposeService from "../gmail/compose";
import type { ComposeFields, ComposeMode } from "../gmail/model";
import type HistoryService from "../history";
import { withUserTx } from "../utils/db-context";
import {
  AppError,
  ConflictError,
  NotConfiguredError,
  NotFoundError,
  ValidationError,
} from "../utils/errors";
import {
  agentActionSchema,
  editActionInputSchema,
  type AgentAction,
  type AgentMessage,
} from "./agent-model";
import type AiService from "./index";
import { parseJson } from "./priority";
import {
  APP_TOOLS,
  appOutcome,
  appToolsFor,
  isAppTool,
  planAppProposal,
  runAppRead,
  type AppToolName,
  type AppToolset,
} from "./app-tools";
import { agentSystem, stepSchema, untrusted } from "./prompts";
import { ReplyExtractor, type AgentStreamEvent } from "./stream";
import {
  PROPOSING_TOOLS,
  TOOL_NAMES,
  TOOL_SPECS,
  runReadTool,
  toolArgs,
  type ToolName,
} from "./tools";
import type { z } from "zod";

/** Model steps per message (reads + proposals + the answer). */
export const MAX_STEPS = 8;
/** Previews one message may produce. */
export const MAX_PROPOSALS = 3;
/** Earlier messages the model sees. */
export const CONTEXT_MESSAGES = 20;
/** Tool results are cut to this many characters before the model sees them. */
export const TOOL_RESULT_CHARS = 6_000;

const FALLBACK_REPLY = "Sorry, I couldn't work that out. Try saying it another way.";

/** What OneDesk keeps about a proposal (the card + what it needs to finish it). */
type StoredEmail = Extract<AgentAction, { kind: "email" }> & {
  draftId: string;
  mode: ComposeMode;
};
type StoredEvent = Extract<AgentAction, { kind: "event" }>;
/** A Phase 6 app write: the card, plus the exact call Corsair holds. */
type StoredApp = Extract<AgentAction, { kind: "app" }> & {
  endpoint: string;
  args: Record<string, unknown>;
};
type Stored = StoredEmail | StoredEvent | StoredApp;

type MessageRow = typeof agentMessagesTable.$inferSelect;

type Step = {
  kind: "answer" | "question" | "tool";
  reply: string;
  tool: string | null;
  args_json: string | null;
};

export default class AgentService {
  constructor(
    private readonly ai: AiService,
    private readonly history: HistoryService,
    private readonly gmail: GmailService,
    private readonly compose: ComposeService,
    private readonly calendar: CalendarService,
    private readonly deps: {
      corsair?: () => CorsairGateway | null;
      approvals?: () => ApprovalGateway | null;
      maxFollowups?: number;
      /** The Phase 6 apps (Drive, Sheets, Docs, Meet, Slack, GitHub, Jira). */
      apps?: AppToolset;
    } = {},
  ) {}

  private get maxFollowups(): number {
    return this.deps.maxFollowups ?? env.AI_MAX_FOLLOWUPS;
  }
  private corsair(): CorsairGateway | null {
    return (this.deps.corsair ?? getCorsair)();
  }
  private approvals(): ApprovalGateway {
    const a = (this.deps.approvals ?? getApprovals)();
    if (!a)
      throw new NotConfiguredError("Corsair", "Connecting apps isn't set up on this server yet.");
    return a;
  }

  // ── conversations ─────────────────────────────────────────────────────────

  async sessions(userId: string) {
    return withUserTx(userId, async (tx) => {
      const rows = await tx
        .select({
          id: agentSessionsTable.id,
          title: agentSessionsTable.title,
          updatedAt: agentSessionsTable.updatedAt,
          pending: sql<number>`(SELECT count(*)::int FROM agent_messages m
            WHERE m.session_id = "agent_sessions"."id" AND m.action_status = 'pending')`,
        })
        .from(agentSessionsTable)
        .where(eq(agentSessionsTable.userId, userId))
        .orderBy(desc(agentSessionsTable.updatedAt))
        .limit(30);
      return {
        items: rows.map((r) => ({
          id: r.id,
          title: r.title || "New conversation",
          updatedAt: r.updatedAt.toISOString(),
          pending: Number(r.pending),
        })),
      };
    });
  }

  async session(userId: string, sessionId: string) {
    return withUserTx(userId, async (tx) => {
      const session = await this.requireSession(tx, userId, sessionId);
      const rows = await tx
        .select()
        .from(agentMessagesTable)
        .where(eq(agentMessagesTable.sessionId, sessionId))
        .orderBy(agentMessagesTable.createdAt, agentMessagesTable.id);
      return {
        id: session.id,
        title: session.title || "New conversation",
        messages: rows.map(toMessage),
        questionsLeft: Math.max(0, this.maxFollowups - session.followupCount),
      };
    });
  }

  /** Deletes a conversation; anything still waiting for approval is cancelled. */
  async deleteSession(userId: string, sessionId: string): Promise<{ deleted: boolean }> {
    const pending = await withUserTx(userId, (tx) =>
      tx
        .select()
        .from(agentMessagesTable)
        .where(
          and(
            eq(agentMessagesTable.sessionId, sessionId),
            eq(agentMessagesTable.userId, userId),
            eq(agentMessagesTable.actionStatus, "pending"),
          ),
        ),
    );
    for (const row of pending) await this.release(userId, row);
    const gone = await withUserTx(userId, (tx) =>
      tx
        .delete(agentSessionsTable)
        .where(and(eq(agentSessionsTable.id, sessionId), eq(agentSessionsTable.userId, userId)))
        .returning({ id: agentSessionsTable.id }),
    );
    return { deleted: gone.length > 0 };
  }

  /** What the assistant did lately (approved actions and sorting), for the History panel. */
  async recentActions(userId: string) {
    const rows = await withUserTx(userId, (tx) =>
      tx
        .select({
          id: historyLogTable.id,
          summary: historyLogTable.summary,
          createdAt: historyLogTable.createdAt,
          sessionId: historyLogTable.agentSessionId,
        })
        .from(historyLogTable)
        .where(and(eq(historyLogTable.userId, userId), eq(historyLogTable.source, "ai")))
        .orderBy(desc(historyLogTable.createdAt))
        .limit(10),
    );
    return { items: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) };
  }

  // ── a turn ────────────────────────────────────────────────────────────────

  /** The person says something; the assistant answers, asks, or proposes actions. */
  async send(
    userId: string,
    input: { sessionId?: string | undefined; text: string },
    now: Date = new Date(),
    /** Called with the reply as it is written (T8.3); the stored reply is the same text. */
    onStream?: (event: AgentStreamEvent) => void,
  ): Promise<{ sessionId: string; messages: AgentMessage[] }> {
    const text = input.text.trim();
    const { sessionId, userMessage, isNew } = await withUserTx(userId, async (tx) => {
      let session = input.sessionId
        ? await this.requireSession(tx, userId, input.sessionId)
        : undefined;
      const isNew = !session;
      if (!session) {
        [session] = await tx
          .insert(agentSessionsTable)
          .values({ userId, title: titleFrom(text) })
          .returning();
      }
      const [userMessage] = await tx
        .insert(agentMessagesTable)
        .values({ sessionId: session!.id, userId, role: "user", content: text })
        .returning();
      await tx
        .update(agentSessionsTable)
        .set({ updatedAt: now })
        .where(eq(agentSessionsTable.id, session!.id));
      return { sessionId: session!.id, userMessage: userMessage!, isNew };
    });
    if (isNew) {
      await withUserTx(userId, (tx) =>
        this.history.log(tx, userId, {
          action: "ai_session_started",
          source: "user",
          summary: `Started a conversation with the assistant: “${titleFrom(text)}”`,
          entityType: "agent_session",
          entityId: sessionId,
          agentSessionId: sessionId,
        }),
      );
    }

    const created: MessageRow[] = [userMessage];
    try {
      await this.ai.run(userId, "chat", async (client, model) => {
        await withUserTx(userId, (tx) =>
          tx
            .update(agentSessionsTable)
            .set({ provider: client.provider, model })
            .where(eq(agentSessionsTable.id, sessionId)),
        );
        await this.turn(userId, sessionId, client, model, now, created, onStream);
      });
    } catch (error) {
      // Keep the person's message; say plainly why there's no answer.
      const reason = error instanceof AppError ? error.userMessage : FALLBACK_REPLY;
      if (!(error instanceof AppError))
        logger.error("Assistant turn failed", { error: name(error) });
      created.push(await this.say(userId, sessionId, reason));
    }
    return { sessionId, messages: created.map(toMessage) };
  }

  private async turn(
    userId: string,
    sessionId: string,
    client: LlmClient,
    model: string,
    now: Date,
    created: MessageRow[],
    onStream?: (event: AgentStreamEvent) => void,
  ): Promise<void> {
    const context = await this.context(userId, sessionId);
    const scratch: LlmMessage[] = [];
    let proposals = 0;
    let stopAsking = context.followups >= this.maxFollowups;
    let invalid = 0;

    for (let step = 0; step < MAX_STEPS; step++) {
      const system = agentSystem({
        today: context.today(now),
        timeZone: context.timeZone,
        myEmail: context.myEmail,
        tools: [...TOOL_SPECS, ...context.appTools.map((n) => APP_TOOLS[n].spec)],
        mayAsk: !stopAsking,
      });
      const request = {
        model,
        system,
        maxTokens: 1_200,
        json: { name: "assistant_step", schema: stepSchema([...TOOL_NAMES, ...context.appTools]) },
        messages: [...context.messages, ...scratch],
      };
      let out;
      if (onStream && client.stream) {
        onStream({ type: "reset" });
        const extractor = new ReplyExtractor((text) => onStream({ type: "text", text }));
        out = await client.stream(request, (piece) => extractor.push(piece));
      } else {
        out = await client.complete(request);
      }
      const parsed = readStep(out.text);
      if (!parsed) {
        if (++invalid >= 2) break;
        scratch.push(
          { role: "assistant", content: out.text.slice(0, 2_000) },
          { role: "user", content: "That wasn't valid JSON for the schema. Answer again as JSON." },
        );
        continue;
      }
      scratch.push({ role: "assistant", content: JSON.stringify(parsed) });

      if (parsed.kind === "answer" || (parsed.kind === "question" && stopAsking && step > 0)) {
        created.push(await this.say(userId, sessionId, parsed.reply || "Done."));
        return;
      }
      if (parsed.kind === "question") {
        if (stopAsking) {
          // D18: no more questions. Make it act, once; a second question becomes the answer.
          scratch.push({
            role: "user",
            content:
              "You may not ask more questions. Propose the action now with the most " +
              "reasonable reading and say what you assumed, or answer and say what is missing.",
          });
          continue;
        }
        created.push(await this.say(userId, sessionId, parsed.reply));
        await withUserTx(userId, (tx) =>
          tx
            .update(agentSessionsTable)
            .set({ followupCount: sql`least(${agentSessionsTable.followupCount} + 1, 3)` })
            .where(eq(agentSessionsTable.id, sessionId)),
        );
        return;
      }

      // A tool of a connected app (Phase 6)?
      if (parsed.tool && isAppTool(parsed.tool) && context.appTools.includes(parsed.tool)) {
        const appTool = parsed.tool;
        const appArgs = APP_TOOLS[appTool].args.safeParse(
          parseJson(parsed.args_json ?? "{}") ?? {},
        );
        if (!appArgs.success) {
          scratch.push({
            role: "user",
            content: `The arguments for ${appTool} were wrong: ${appArgs.error.issues[0]?.message ?? "check them"}. Try again.`,
          });
          continue;
        }
        if ("proposes" in APP_TOOLS[appTool]) {
          if (proposals >= MAX_PROPOSALS) {
            scratch.push({
              role: "user",
              content: "No more previews in this message. Answer now.",
            });
            continue;
          }
          if (parsed.reply.trim()) created.push(await this.say(userId, sessionId, parsed.reply));
          try {
            created.push(await this.proposeApp(userId, sessionId, appTool, appArgs.data));
            proposals += 1;
            stopAsking = false;
            await withUserTx(userId, (tx) =>
              tx
                .update(agentSessionsTable)
                .set({ followupCount: 0 })
                .where(eq(agentSessionsTable.id, sessionId)),
            );
            scratch.push({
              role: "user",
              content:
                "A preview was created; the person will approve or cancel it. Do anything " +
                "else they asked for, then answer briefly (don't say it was done).",
            });
          } catch (error) {
            const why = error instanceof AppError ? error.userMessage : "it couldn't be prepared";
            if (!(error instanceof AppError))
              logger.warn("Proposal failed", { error: name(error) });
            scratch.push({ role: "user", content: `That couldn't be prepared: ${why}` });
          }
          continue;
        }
        let appResult: unknown;
        try {
          appResult = await runAppRead(this.requireApps(), userId, appTool, appArgs.data);
        } catch (error) {
          appResult = {
            error: error instanceof AppError ? error.userMessage : "That lookup failed.",
          };
        }
        scratch.push({
          role: "user",
          content: `Result of ${appTool}:\n${untrusted(appTool, JSON.stringify(appResult), TOOL_RESULT_CHARS)}`,
        });
        continue;
      }

      // A tool.
      const tool = parsed.tool as ToolName | null;
      if (!tool || !TOOL_NAMES.includes(tool)) {
        scratch.push({
          role: "user",
          content: `Unknown tool. Use one of: ${[...TOOL_NAMES, ...context.appTools].join(", ")}.`,
        });
        continue;
      }
      const args = toolArgs[tool].safeParse(parseJson(parsed.args_json ?? "{}") ?? {});
      if (!args.success) {
        scratch.push({
          role: "user",
          content: `The arguments for ${tool} were wrong: ${args.error.issues[0]?.message ?? "check them"}. Try again.`,
        });
        continue;
      }

      if (PROPOSING_TOOLS.has(tool)) {
        if (proposals >= MAX_PROPOSALS) {
          scratch.push({ role: "user", content: "No more previews in this message. Answer now." });
          continue;
        }
        if (parsed.reply.trim()) created.push(await this.say(userId, sessionId, parsed.reply));
        try {
          const action =
            tool === "draft_email"
              ? await this.proposeEmail(
                  userId,
                  sessionId,
                  args.data as z.output<typeof toolArgs.draft_email>,
                )
              : await this.proposeEvent(
                  userId,
                  sessionId,
                  args.data as z.output<typeof toolArgs.create_event>,
                  context.timeZone,
                );
          created.push(action);
          proposals += 1;
          stopAsking = false;
          await withUserTx(userId, (tx) =>
            tx
              .update(agentSessionsTable)
              .set({ followupCount: 0 })
              .where(eq(agentSessionsTable.id, sessionId)),
          );
          scratch.push({
            role: "user",
            content:
              "A preview was created; the person will approve or cancel it. Do anything " +
              "else they asked for, then answer briefly (don't say it was sent or created).",
          });
        } catch (error) {
          const why = error instanceof AppError ? error.userMessage : "it couldn't be prepared";
          if (!(error instanceof AppError)) logger.warn("Proposal failed", { error: name(error) });
          scratch.push({ role: "user", content: `That couldn't be prepared: ${why}` });
        }
        continue;
      }

      let result: unknown;
      try {
        result = await runReadTool(
          { gmail: this.gmail, calendar: this.calendar },
          userId,
          tool as Exclude<ToolName, "draft_email" | "create_event">,
          args.data,
        );
      } catch (error) {
        result = { error: error instanceof AppError ? error.userMessage : "That lookup failed." };
      }
      scratch.push({
        role: "user",
        content: `Result of ${tool}:\n${untrusted(tool, JSON.stringify(result), TOOL_RESULT_CHARS)}`,
      });
    }
    created.push(
      await this.say(
        userId,
        sessionId,
        proposals > 0 ? "I've prepared that for you to check below." : FALLBACK_REPLY,
      ),
    );
  }

  // ── proposals (held by Corsair) ───────────────────────────────────────────

  private async proposeEmail(
    userId: string,
    sessionId: string,
    args: z.output<typeof toolArgs.draft_email>,
  ): Promise<MessageRow> {
    const gateway = this.requireGateway();
    let fields: ComposeFields = {
      mode: "new",
      threading: null,
      to: args.to.map((email) => ({ email, name: "" })),
      cc: args.cc.map((email) => ({ email, name: "" })),
      bcc: [],
      subject: args.subject,
      body: args.body,
      attachmentIds: [],
    };
    let inReplyTo: StoredEmail["inReplyTo"] = null;
    if (args.reply_to_id) {
      const context = await this.compose.context(userId, "reply", args.reply_to_id);
      fields = {
        ...fields,
        mode: "reply",
        threading: context.threading,
        subject: args.subject || context.subject,
        body: `${args.body}${context.body}`,
      };
      const [original] = await withUserTx(userId, (tx) =>
        tx
          .select({ subject: emailsTable.subject, from: emailsTable.fromEmail })
          .from(emailsTable)
          .where(and(eq(emailsTable.userId, userId), eq(emailsTable.id, args.reply_to_id!))),
      );
      inReplyTo = original ? { subject: original.subject, from: original.from } : null;
    }
    // The draft is OneDesk's (as the person); only sending it is held for approval.
    const { draftId } = await this.compose.saveDraft(userId, fields);
    const token = await this.hold(() => gateway.gmail.sendDraft(userId, draftId));
    const recipients = [...args.to, ...args.cc];
    const stored: StoredEmail = {
      kind: "email",
      to: args.to,
      cc: args.cc,
      subject: fields.subject,
      body: args.body,
      inReplyTo,
      unfamiliar: await this.unfamiliar(userId, recipients),
      draftId,
      mode: fields.mode,
    };
    return this.saveAction(userId, sessionId, stored, token);
  }

  /** A Phase 6 app write: planned (and checked), then held by Corsair (D94). */
  private async proposeApp(
    userId: string,
    sessionId: string,
    tool: AppToolName,
    args: unknown,
  ): Promise<MessageRow> {
    const apps = this.requireApps();
    const plan = await planAppProposal(apps, userId, tool, args);
    const token = await apps.client.hold(userId, plan.provider, plan.endpoint, plan.args);
    const stored: StoredApp = {
      kind: "app",
      app: plan.provider,
      operation: plan.operation,
      title: plan.title,
      lines: plan.lines,
      body: plan.body,
      unfamiliar: [],
      endpoint: plan.endpoint,
      args: plan.args,
    };
    return this.saveAction(userId, sessionId, stored, token);
  }

  private requireApps(): AppToolset {
    if (!this.deps.apps) {
      throw new NotConfiguredError("Apps", "Connecting apps isn't set up on this server yet.");
    }
    return this.deps.apps;
  }

  private async proposeEvent(
    userId: string,
    sessionId: string,
    args: z.output<typeof toolArgs.create_event>,
    timeZone: string,
  ): Promise<MessageRow> {
    const stored: StoredEvent = {
      kind: "event",
      title: args.title,
      allDay: args.all_day,
      start: args.start,
      end: args.end,
      timeZone,
      location: args.location,
      description: args.description,
      guests: args.guests,
      meet: args.add_meet,
      unfamiliar: await this.unfamiliar(userId, args.guests),
    };
    const token = await this.holdEvent(userId, stored);
    return this.saveAction(userId, sessionId, stored, token);
  }

  private async holdEvent(userId: string, stored: StoredEvent): Promise<string> {
    const gateway = this.requireGateway();
    const { event } = this.calendar.googleEventFor(eventInput(stored));
    return this.hold(() => gateway.calendar.createEvent(userId, event));
  }

  /**
   * Makes the write as the assistant. Corsair's strict mode must hold it: anything
   * else (it ran, or a different error) is a failure, never a silent send.
   */
  private async hold(write: () => Promise<unknown>): Promise<string> {
    try {
      await runAsAgent(write);
    } catch (error) {
      const token = heldApprovalToken(error);
      if (token) return token;
      throw error;
    }
    logger.error("Corsair ran an assistant write without holding it");
    throw new ActionError(
      "assistant write not held",
      "That couldn't be prepared safely. Nothing was sent.",
    );
  }

  // ── the person decides ────────────────────────────────────────────────────

  /** Approve (after the confirmation dialog): runs exactly what the card shows. */
  async approve(userId: string, messageId: string): Promise<{ message: AgentMessage }> {
    // Claim it first, so a double click can't run it twice.
    const row = await this.claim(userId, messageId);
    const stored = row.action as Stored;
    try {
      const approvals = this.approvals();
      let token = row.permissionToken!;
      if (!(await approvals.decide(userId, token, "approved"))) {
        const held = await approvals.find(userId, token);
        if (held?.status !== "expired" && held?.status !== "pending") {
          throw new ConflictError("held action not pending", "This was already handled.");
        }
        // Corsair's hold ran out while the card was open: hold it again and approve it.
        token =
          stored.kind === "email"
            ? await this.hold(() => this.requireGateway().gmail.sendDraft(userId, stored.draftId))
            : stored.kind === "app"
              ? await this.requireApps().client.hold(
                  userId,
                  stored.app,
                  stored.endpoint,
                  stored.args,
                )
              : await this.holdEvent(userId, stored);
        await this.setToken(userId, messageId, token);
        if (!(await approvals.decide(userId, token, "approved"))) {
          throw new ConflictError("held action not pending", "This was already handled.");
        }
      }
      const result = await approvals.execute(userId, token);
      let summary: string;
      if (stored.kind === "email") {
        const sent = result as { id?: string; threadId?: string } | null;
        if (!sent?.id)
          throw new ActionError("send result missing", "Gmail didn't confirm the send.");
        await this.compose.recordApprovedSend(
          userId,
          { id: sent.id, threadId: sent.threadId ?? sent.id },
          {
            mode: stored.mode,
            subject: stored.subject,
            recipients: [...stored.to, ...stored.cc],
            agentSessionId: row.sessionId,
          },
        );
        summary = `Sent to ${people([...stored.to, ...stored.cc])}.`;
      } else if (stored.kind === "app") {
        const outcome = appOutcome(
          { operation: stored.operation as AppToolName, lines: stored.lines },
          result,
        );
        await this.requireApps().client.record(userId, {
          provider: stored.app,
          operation: stored.operation,
          source: "ai",
          summary: outcome.history,
          agentSessionId: row.sessionId,
        });
        summary = outcome.message;
      } else {
        const created = result as CalendarApiEvent | null;
        if (!created?.id)
          throw new ActionError("event result missing", "Google didn't confirm the event.");
        const { invited } = await this.calendar.createApprovedEvent(
          userId,
          created,
          eventInput(stored),
          row.sessionId,
        );
        summary = invited
          ? `Added to your calendar and invited ${invited}.`
          : "Added to your calendar.";
      }
      return { message: toMessage(await this.finish(userId, messageId, "done", null, summary)) };
    } catch (error) {
      const why =
        error instanceof AppError
          ? error.userMessage
          : "Something went wrong, so it may not have gone through. Check before trying again.";
      if (!(error instanceof AppError))
        logger.error("Approved action failed", { error: name(error) });
      return { message: toMessage(await this.finish(userId, messageId, "failed", why, null)) };
    }
  }

  /** Cancel: Corsair's hold is denied and the draft (if any) removed. */
  async deny(userId: string, messageId: string): Promise<{ message: AgentMessage }> {
    const row = await this.pendingAction(userId, messageId);
    await this.release(userId, row);
    return {
      message: toMessage(await this.finish(userId, messageId, "denied", null, null, "pending")),
    };
  }

  /** The person changes the preview before approving. */
  async edit(
    userId: string,
    input: z.output<typeof editActionInputSchema>,
  ): Promise<{ message: AgentMessage }> {
    const row = await this.pendingAction(userId, input.messageId);
    const stored = row.action as Stored;
    let next: Stored;
    let token = row.permissionToken!;
    if (stored.kind === "app") {
      throw new ValidationError(
        "app edit",
        "This one can't be edited here. Cancel it and ask the assistant again.",
      );
    }
    if (stored.kind === "email") {
      if (!input.email) throw new ValidationError("edit kind", "Edit the email's fields.");
      const e = input.email;
      // Same draft, new content: the held send (of that draft) stays valid.
      await this.compose.saveDraft(userId, {
        draftId: stored.draftId,
        mode: stored.mode,
        threading: await this.threadingOf(userId, stored),
        to: e.to.map((email) => ({ email, name: "" })),
        cc: e.cc.map((email) => ({ email, name: "" })),
        bcc: [],
        subject: e.subject,
        body: stored.mode === "reply" ? `${e.body}${await this.quoteOf(userId, stored)}` : e.body,
        attachmentIds: [],
      });
      next = {
        ...stored,
        to: e.to,
        cc: e.cc,
        subject: e.subject,
        body: e.body,
        unfamiliar: await this.unfamiliar(userId, [...e.to, ...e.cc]),
      };
    } else {
      if (!input.event) throw new ValidationError("edit kind", "Edit the event's fields.");
      const e = input.event;
      if (Date.parse(e.end) <= Date.parse(e.start)) {
        throw new ValidationError("event order", "The event must end after it starts.");
      }
      next = {
        ...stored,
        title: e.title,
        allDay: false,
        start: e.start,
        end: e.end,
        guests: e.guests,
        location: e.location,
        meet: e.meet,
        unfamiliar: await this.unfamiliar(userId, e.guests),
      };
      // Corsair stored the old event: deny that hold and hold the new one.
      await this.approvals().decide(userId, token, "denied");
      token = await this.holdEvent(userId, next);
    }
    const [updated] = await withUserTx(userId, (tx) =>
      tx
        .update(agentMessagesTable)
        .set({ action: next as Record<string, unknown>, permissionToken: token })
        .where(
          and(
            eq(agentMessagesTable.id, input.messageId),
            eq(agentMessagesTable.actionStatus, "pending"),
          ),
        )
        .returning(),
    );
    if (!updated) throw new ConflictError("action changed", "This was already handled.");
    return { message: toMessage(updated) };
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private requireGateway(): CorsairGateway {
    const gateway = this.corsair();
    if (!gateway)
      throw new NotConfiguredError("Corsair", "Connecting apps isn't set up on this server yet.");
    return gateway;
  }

  private async requireSession(
    tx: Parameters<Parameters<typeof withUserTx>[1]>[0],
    userId: string,
    id: string,
  ) {
    const [session] = await tx
      .select()
      .from(agentSessionsTable)
      .where(and(eq(agentSessionsTable.id, id), eq(agentSessionsTable.userId, userId)));
    if (!session) throw new NotFoundError("conversation");
    return session;
  }

  /** The conversation so far, as the model sees it, plus the person's zone and address. */
  private async context(userId: string, sessionId: string) {
    return withUserTx(userId, async (tx) => {
      const session = await this.requireSession(tx, userId, sessionId);
      const rows = await tx
        .select()
        .from(agentMessagesTable)
        .where(eq(agentMessagesTable.sessionId, sessionId))
        .orderBy(desc(agentMessagesTable.createdAt), desc(agentMessagesTable.id))
        .limit(CONTEXT_MESSAGES);
      const [settings] = await tx
        .select({ timezone: userSettingsTable.timezone })
        .from(userSettingsTable)
        .where(eq(userSettingsTable.userId, userId));
      const [gmail] = await tx
        .select({ email: connectedAccountsTable.accountEmail })
        .from(connectedAccountsTable)
        .where(
          and(
            eq(connectedAccountsTable.userId, userId),
            eq(connectedAccountsTable.provider, "gmail"),
          ),
        );
      const timeZone = settings?.timezone ?? "UTC";
      const connected = await tx
        .select({ provider: connectedAccountsTable.provider })
        .from(connectedAccountsTable)
        .where(
          and(
            eq(connectedAccountsTable.userId, userId),
            eq(connectedAccountsTable.status, "connected"),
          ),
        );
      const appTools = this.deps.apps ? appToolsFor(new Set(connected.map((c) => c.provider))) : [];
      const messages: LlmMessage[] = rows.reverse().map((r) => {
        if (r.role === "user") return { role: "user", content: r.content };
        if (r.role === "assistant") return { role: "assistant", content: r.content };
        return { role: "assistant", content: `[${describe(r)}]` };
      });
      return {
        messages,
        followups: session.followupCount,
        appTools,
        timeZone,
        myEmail: gmail?.email ?? null,
        today: (now: Date) =>
          new Intl.DateTimeFormat("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            timeZone,
            timeZoneName: "shortOffset",
          }).format(now),
      };
    });
  }

  private async say(userId: string, sessionId: string, content: string): Promise<MessageRow> {
    const [row] = await withUserTx(userId, (tx) =>
      tx
        .insert(agentMessagesTable)
        .values({ sessionId, userId, role: "assistant", content: content.slice(0, 20_000) })
        .returning(),
    );
    return row!;
  }

  private async saveAction(
    userId: string,
    sessionId: string,
    stored: Stored,
    token: string,
  ): Promise<MessageRow> {
    const [row] = await withUserTx(userId, (tx) =>
      tx
        .insert(agentMessagesTable)
        .values({
          sessionId,
          userId,
          role: "action",
          content: describeStored(stored),
          action: stored as Record<string, unknown>,
          actionStatus: "pending",
          permissionToken: token,
        })
        .returning(),
    );
    return row!;
  }

  private async pendingAction(userId: string, messageId: string): Promise<MessageRow> {
    const [row] = await withUserTx(userId, (tx) =>
      tx
        .select()
        .from(agentMessagesTable)
        .where(and(eq(agentMessagesTable.id, messageId), eq(agentMessagesTable.userId, userId))),
    );
    if (!row || row.role !== "action") throw new NotFoundError("action");
    if (row.actionStatus !== "pending") {
      throw new ConflictError("action not pending", "This was already handled.");
    }
    return row;
  }

  private async claim(userId: string, messageId: string): Promise<MessageRow> {
    const [row] = await withUserTx(userId, (tx) =>
      tx
        .update(agentMessagesTable)
        .set({ actionStatus: "running" })
        .where(
          and(
            eq(agentMessagesTable.id, messageId),
            eq(agentMessagesTable.userId, userId),
            eq(agentMessagesTable.actionStatus, "pending"),
          ),
        )
        .returning(),
    );
    if (row) return row;
    await this.pendingAction(userId, messageId); // NotFound or "already handled"
    throw new ConflictError("action not pending", "This was already handled.");
  }

  private async setToken(userId: string, messageId: string, token: string): Promise<void> {
    await withUserTx(userId, (tx) =>
      tx
        .update(agentMessagesTable)
        .set({ permissionToken: token })
        .where(and(eq(agentMessagesTable.id, messageId), eq(agentMessagesTable.userId, userId))),
    );
  }

  private async finish(
    userId: string,
    messageId: string,
    status: AgentActionStatus,
    error: string | null,
    outcome: string | null,
    from: AgentActionStatus = "running",
  ): Promise<MessageRow> {
    const [row] = await withUserTx(userId, (tx) =>
      tx
        .update(agentMessagesTable)
        .set({
          actionStatus: status,
          error: error?.slice(0, 500) ?? null,
          ...(outcome ? { content: outcome } : {}),
        })
        .where(
          and(
            eq(agentMessagesTable.id, messageId),
            eq(agentMessagesTable.userId, userId),
            eq(agentMessagesTable.actionStatus, from),
          ),
        )
        .returning(),
    );
    if (!row) throw new ConflictError("action changed", "This was already handled.");
    return row;
  }

  /** Cancels Corsair's hold and removes an unsent draft (best effort). */
  private async release(userId: string, row: MessageRow): Promise<void> {
    const stored = row.action as Stored | null;
    if (row.permissionToken) {
      await this.approvals()
        .decide(userId, row.permissionToken, "denied")
        .catch(() => false);
    }
    if (stored?.kind === "email") {
      await this.compose.deleteDraft(userId, stored.draftId).catch(() => undefined);
    }
  }

  /** Addresses the person has never exchanged mail with (lower-cased). */
  private async unfamiliar(userId: string, addresses: string[]): Promise<string[]> {
    const wanted = [...new Set(addresses.map((a) => a.toLowerCase()))];
    if (wanted.length === 0) return [];
    const known = await withUserTx(userId, (tx) =>
      tx.execute<{ email: string }>(sql`
        SELECT DISTINCT lower(c.email) AS email FROM (
          SELECT e.from_email AS email FROM ${emailsTable} e WHERE e.user_id = ${userId}
          UNION ALL
          SELECT r->>'email' FROM ${emailsTable} e, jsonb_array_elements(e.to_recipients || e.cc) r
            WHERE e.user_id = ${userId}
        ) c
        WHERE lower(c.email) IN (${sql.join(
          wanted.map((w) => sql`${w}`),
          sql`, `,
        )})`),
    );
    const seen = new Set(known.rows.map((r) => r.email));
    return wanted.filter((a) => !seen.has(a));
  }

  private async threadingOf(userId: string, stored: StoredEmail) {
    if (stored.mode !== "reply") return null;
    const draft = await this.compose.draft(userId, stored.draftId);
    return draft.threading;
  }

  private async quoteOf(userId: string, stored: StoredEmail): Promise<string> {
    const draft = await this.compose.draft(userId, stored.draftId);
    const at = draft.body.indexOf("\n\nOn ");
    return at >= 0 ? draft.body.slice(at) : "";
  }
}

// ── helpers ───────────────────────────────────────────────────────────────────

/** An approved or proposed action that couldn't be completed safely. */
export class ActionError extends AppError {
  readonly code = "BAD_GATEWAY";
}

function readStep(text: string): Step | null {
  const value = parseJson(text) as Partial<Step> | null;
  if (!value || typeof value !== "object") return null;
  if (value.kind !== "answer" && value.kind !== "question" && value.kind !== "tool") return null;
  return {
    kind: value.kind,
    reply: typeof value.reply === "string" ? value.reply.slice(0, 8_000) : "",
    tool: typeof value.tool === "string" ? value.tool : null,
    args_json: typeof value.args_json === "string" ? value.args_json : null,
  };
}

function eventInput(e: StoredEvent) {
  return e.allDay
    ? {
        title: e.title,
        allDay: true,
        startDate: e.start,
        endDate: e.end,
        timeZone: e.timeZone,
        location: e.location,
        description: e.description,
        guests: e.guests,
        meet: e.meet,
      }
    : {
        title: e.title,
        allDay: false,
        startAt: e.start,
        endAt: e.end,
        timeZone: e.timeZone,
        location: e.location,
        description: e.description,
        guests: e.guests,
        meet: e.meet,
      };
}

function toMessage(row: MessageRow): AgentMessage {
  const action = row.action ? agentActionSchema.safeParse(row.action) : null;
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    action: action?.success ? action.data : null,
    actionStatus: row.actionStatus,
    error: row.error,
  };
}

function describeStored(s: Stored): string {
  if (s.kind === "app") {
    return `${s.title}: ${s.lines.map((l) => `${l.label} ${l.value}`).join(", ")}`.slice(0, 500);
  }
  return s.kind === "email"
    ? `Email to ${people([...s.to, ...s.cc])}: “${s.subject || "(no subject)"}”`
    : `Event “${s.title}” (${s.start} – ${s.end})${s.guests.length ? ` with ${people(s.guests)}` : ""}`;
}

/** How an earlier proposal appears to the model in later turns. */
function describe(row: MessageRow): string {
  const status: Record<AgentActionStatus, string> = {
    pending: "waiting for the person to approve",
    running: "being sent",
    done: "approved and done",
    denied: "cancelled by the person",
    failed: "failed",
    expired: "expired",
  };
  return `Proposed: ${row.content} — ${status[row.actionStatus ?? "pending"]}`;
}

function titleFrom(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
}

function people(list: string[]): string {
  if (list.length === 0) return "nobody";
  const [first, ...rest] = list;
  return rest.length === 0 ? first! : `${first} and ${rest.length} more`;
}

function name(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}
