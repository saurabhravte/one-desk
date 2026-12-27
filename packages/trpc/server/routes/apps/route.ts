/**
 * The Phase 6 apps (T6.1–T6.7): one router per app, mounted as `drive`, `sheets`, `docs`,
 * `meet`, `slack`, `github`, `jira`. Reads are ordinary queries; writes are mutations the
 * page sends only after its confirm dialog, under the per-person "send" limit. No input
 * carries a user id: every call is for the signed-in person.
 */
import {
  docCreateInputSchema,
  docCreateOutputSchema,
  docReadInputSchema,
  docReadOutputSchema,
  docsListInputSchema,
  docsListOutputSchema,
} from "@repo/services/docs";
import { driveListInputSchema, driveListOutputSchema } from "@repo/services/drive";
import {
  githubCreateIssueInputSchema,
  githubCreateIssueOutputSchema,
  githubMineInputSchema,
  githubMineOutputSchema,
} from "@repo/services/github";
import {
  jiraCreateInputSchema,
  jiraCreateOutputSchema,
  jiraMineOutputSchema,
  jiraProjectsOutputSchema,
  jiraTransitionInputSchema,
  jiraTransitionOutputSchema,
  jiraTransitionsInputSchema,
  jiraTransitionsOutputSchema,
} from "@repo/services/jira";
import { meetCreateOutputSchema, meetRecentOutputSchema } from "@repo/services/meet";
import {
  appendRowInputSchema,
  appendRowOutputSchema,
  sheetReadInputSchema,
  sheetReadOutputSchema,
  sheetsListInputSchema,
  sheetsListOutputSchema,
  sheetTabsInputSchema,
  sheetTabsOutputSchema,
} from "@repo/services/sheets";
import {
  slackChannelsOutputSchema,
  slackHistoryInputSchema,
  slackHistoryOutputSchema,
  slackPostInputSchema,
  slackPostOutputSchema,
} from "@repo/services/slack";
import { zodUndefinedModel } from "../../schema";
import {
  docsService,
  driveService,
  githubService,
  jiraService,
  meetService,
  sheetsService,
  slackService,
} from "../../services";
import { protectedProcedure, rateLimitedProcedure, router } from "../../trpc";
import { generatePath } from "../../utils/path-generator";

const meta = (app: string, method: "GET" | "POST", path: string) => ({
  openapi: { method, path: generatePath(`/${app}`)(path), tags: ["Apps"], protect: true },
});

export const driveRouter = router({
  list: protectedProcedure
    .meta(meta("drive", "GET", "/files"))
    .input(driveListInputSchema)
    .output(driveListOutputSchema)
    .query(({ ctx, input }) => driveService.list(ctx.auth.userId, input)),
});

export const sheetsRouter = router({
  list: protectedProcedure
    .meta(meta("sheets", "GET", "/spreadsheets"))
    .input(sheetsListInputSchema)
    .output(sheetsListOutputSchema)
    .query(({ ctx, input }) => sheetsService.list(ctx.auth.userId, input)),
  tabs: protectedProcedure
    .meta(meta("sheets", "GET", "/tabs"))
    .input(sheetTabsInputSchema)
    .output(sheetTabsOutputSchema)
    .query(({ ctx, input }) => sheetsService.tabs(ctx.auth.userId, input.spreadsheetId)),
  read: protectedProcedure
    .meta(meta("sheets", "GET", "/values"))
    .input(sheetReadInputSchema)
    .output(sheetReadOutputSchema)
    .query(({ ctx, input }) => sheetsService.read(ctx.auth.userId, input)),
  appendRow: rateLimitedProcedure("send")
    .meta(meta("sheets", "POST", "/rows"))
    .input(appendRowInputSchema)
    .output(appendRowOutputSchema)
    .mutation(({ ctx, input }) => sheetsService.appendRow(ctx.auth.userId, input)),
});

export const docsRouter = router({
  list: protectedProcedure
    .meta(meta("docs", "GET", "/documents"))
    .input(docsListInputSchema)
    .output(docsListOutputSchema)
    .query(({ ctx, input }) => docsService.list(ctx.auth.userId, input)),
  read: protectedProcedure
    .meta(meta("docs", "GET", "/document"))
    .input(docReadInputSchema)
    .output(docReadOutputSchema)
    .query(({ ctx, input }) => docsService.read(ctx.auth.userId, input.documentId)),
  create: rateLimitedProcedure("send")
    .meta(meta("docs", "POST", "/documents"))
    .input(docCreateInputSchema)
    .output(docCreateOutputSchema)
    .mutation(({ ctx, input }) => docsService.create(ctx.auth.userId, input)),
});

export const meetRouter = router({
  recent: protectedProcedure
    .meta(meta("meet", "GET", "/recent"))
    .input(zodUndefinedModel)
    .output(meetRecentOutputSchema)
    .query(({ ctx }) => meetService.recent(ctx.auth.userId)),
  create: rateLimitedProcedure("send")
    .meta(meta("meet", "POST", "/spaces"))
    .input(zodUndefinedModel)
    .output(meetCreateOutputSchema)
    .mutation(({ ctx }) => meetService.create(ctx.auth.userId)),
});

export const slackRouter = router({
  channels: protectedProcedure
    .meta(meta("slack", "GET", "/channels"))
    .input(zodUndefinedModel)
    .output(slackChannelsOutputSchema)
    .query(({ ctx }) => slackService.channels(ctx.auth.userId)),
  history: protectedProcedure
    .meta(meta("slack", "GET", "/history"))
    .input(slackHistoryInputSchema)
    .output(slackHistoryOutputSchema)
    .query(({ ctx, input }) => slackService.history(ctx.auth.userId, input.channel)),
  post: rateLimitedProcedure("send")
    .meta(meta("slack", "POST", "/messages"))
    .input(slackPostInputSchema)
    .output(slackPostOutputSchema)
    .mutation(({ ctx, input }) => slackService.post(ctx.auth.userId, input)),
});

export const githubRouter = router({
  mine: protectedProcedure
    .meta(meta("github", "GET", "/mine"))
    .input(githubMineInputSchema)
    .output(githubMineOutputSchema)
    .query(({ ctx, input }) => githubService.mine(ctx.auth.userId, input.kind)),
  createIssue: rateLimitedProcedure("send")
    .meta(meta("github", "POST", "/issues"))
    .input(githubCreateIssueInputSchema)
    .output(githubCreateIssueOutputSchema)
    .mutation(({ ctx, input }) => githubService.createIssue(ctx.auth.userId, input)),
});

export const jiraRouter = router({
  mine: protectedProcedure
    .meta(meta("jira", "GET", "/mine"))
    .input(zodUndefinedModel)
    .output(jiraMineOutputSchema)
    .query(({ ctx }) => jiraService.mine(ctx.auth.userId)),
  projects: protectedProcedure
    .meta(meta("jira", "GET", "/projects"))
    .input(zodUndefinedModel)
    .output(jiraProjectsOutputSchema)
    .query(({ ctx }) => jiraService.projects(ctx.auth.userId)),
  transitions: protectedProcedure
    .meta(meta("jira", "GET", "/transitions"))
    .input(jiraTransitionsInputSchema)
    .output(jiraTransitionsOutputSchema)
    .query(({ ctx, input }) => jiraService.transitions(ctx.auth.userId, input.key)),
  create: rateLimitedProcedure("send")
    .meta(meta("jira", "POST", "/issues"))
    .input(jiraCreateInputSchema)
    .output(jiraCreateOutputSchema)
    .mutation(({ ctx, input }) => jiraService.create(ctx.auth.userId, input)),
  transition: rateLimitedProcedure("send")
    .meta(meta("jira", "POST", "/transition"))
    .input(jiraTransitionInputSchema)
    .output(jiraTransitionOutputSchema)
    .mutation(({ ctx, input }) => jiraService.transition(ctx.auth.userId, input)),
});
