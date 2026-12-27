/**
 * The assistant's tools for the Phase 6 apps (T6.1–T6.7 "agent tools"). Same rules as
 * tools.ts: typed arguments, no user id, the person is the server's. A tool is offered
 * only when its app is connected. Reading tools run at once (results go to the model as
 * untrusted data); proposing tools become a preview that Corsair holds until the person
 * approves it (D94). Every endpoint is also on the gateway's allowlist (APP_ENDPOINTS).
 */
import { z } from "zod";
import { slackOk } from "../slack";
import type DocsService from "../docs";
import type DriveService from "../drive";
import type GithubService from "../github";
import type JiraService from "../jira";
import type MeetService from "../meet";
import type SheetsService from "../sheets";
import type SlackService from "../slack";
import { meetLink } from "../meet";
import { githubIssueResult, repoSchema } from "../github";
import { type AppClient, type AppProvider, str } from "../apps/shared";
import { ValidationError } from "../utils/errors";
import type { ToolSpec } from "./prompts";

export type AppToolset = {
  client: AppClient;
  drive: DriveService;
  sheets: SheetsService;
  docs: DocsService;
  meet: MeetService;
  slack: SlackService;
  github: GithubService;
  jira: JiraService;
};

const gid = z.string().regex(/^[A-Za-z0-9_-]{10,200}$/);
const slackChannel = z.string().regex(/^[CGD][A-Z0-9]{6,20}$/);
const jiraKey = z.string().regex(/^[A-Z][A-Z0-9_]{0,19}-\d{1,9}$/);

type AppTool = {
  provider: AppProvider;
  spec: ToolSpec;
  args: z.ZodType;
  /** Proposes a write (held for approval) instead of reading. */
  proposes?: true;
};

export const APP_TOOLS = {
  drive_search: {
    provider: "google_drive",
    args: z.object({ query: z.string().trim().max(200).default("") }),
    spec: {
      name: "drive_search",
      description: "Finds the person's Google Drive files (newest first without a query).",
      args: '{"query"?: string}',
    },
  },
  sheets_find: {
    provider: "google_sheets",
    args: z.object({ query: z.string().trim().max(200).default("") }),
    spec: {
      name: "sheets_find",
      description: "Finds the person's spreadsheets by name.",
      args: '{"query"?: string}',
    },
  },
  sheet_read: {
    provider: "google_sheets",
    args: z.object({
      spreadsheet_id: gid,
      sheet: z.string().trim().min(1).max(100).default("Sheet1"),
    }),
    spec: {
      name: "sheet_read",
      description: "Reads the first 200 rows of one sheet (tab) of a spreadsheet.",
      args: '{"spreadsheet_id": string, "sheet"?: string}',
    },
  },
  sheet_append_row: {
    provider: "google_sheets",
    proposes: true,
    args: z.object({
      spreadsheet_id: gid,
      sheet: z.string().trim().min(1).max(100),
      values: z.array(z.string().max(5_000)).min(1).max(26),
    }),
    spec: {
      name: "sheet_append_row",
      description: "Proposes adding one row at the end of a sheet (NOT done until approved).",
      args: '{"spreadsheet_id": string, "sheet": string, "values": [string]}',
    },
  },
  docs_find: {
    provider: "google_docs",
    args: z.object({ query: z.string().trim().max(200).default("") }),
    spec: {
      name: "docs_find",
      description: "Finds the person's Google Docs by name.",
      args: '{"query"?: string}',
    },
  },
  doc_read: {
    provider: "google_docs",
    args: z.object({ document_id: gid }),
    spec: {
      name: "doc_read",
      description: "Reads a Google Doc's text.",
      args: '{"document_id": string}',
    },
  },
  doc_create: {
    provider: "google_docs",
    proposes: true,
    args: z.object({
      title: z.string().trim().min(1).max(200),
      markdown: z.string().min(1).max(100_000),
    }),
    spec: {
      name: "doc_create",
      description: "Proposes a new Google Doc written in Markdown (NOT created until approved).",
      args: '{"title": string, "markdown": string}',
    },
  },
  meet_recent: {
    provider: "google_meet",
    args: z.object({}),
    spec: {
      name: "meet_recent",
      description: "Lists the person's recent Google Meet meetings.",
      args: "{}",
    },
  },
  meet_create: {
    provider: "google_meet",
    proposes: true,
    args: z.object({}),
    spec: {
      name: "meet_create",
      description:
        "Proposes a new Google Meet link (NOT made until approved). For a meeting at a time, prefer create_event with add_meet.",
      args: "{}",
    },
  },
  slack_channels: {
    provider: "slack",
    args: z.object({}),
    spec: {
      name: "slack_channels",
      description: "Lists the person's Slack channels with their ids.",
      args: "{}",
    },
  },
  slack_read: {
    provider: "slack",
    args: z.object({ channel_id: slackChannel }),
    spec: {
      name: "slack_read",
      description: "Reads the latest 30 messages in a Slack channel.",
      args: '{"channel_id": string}',
    },
  },
  slack_post: {
    provider: "slack",
    proposes: true,
    args: z.object({ channel_id: slackChannel, text: z.string().min(1).max(4_000) }),
    spec: {
      name: "slack_post",
      description:
        "Proposes a Slack message as the person (NOT posted until approved). Use a channel id from slack_channels.",
      args: '{"channel_id": string, "text": string}',
    },
  },
  github_mine: {
    provider: "github",
    args: z.object({ kind: z.enum(["issues", "prs"]).default("issues") }),
    spec: {
      name: "github_mine",
      description: "Lists open GitHub issues or pull requests the person is involved in.",
      args: '{"kind"?: "issues"|"prs"}',
    },
  },
  github_create_issue: {
    provider: "github",
    proposes: true,
    args: z.object({
      repo: repoSchema,
      title: z.string().trim().min(1).max(256),
      body: z.string().max(20_000).default(""),
    }),
    spec: {
      name: "github_create_issue",
      description: "Proposes a new GitHub issue (NOT opened until approved).",
      args: '{"repo": "owner/name", "title": string, "body"?: string}',
    },
  },
  jira_mine: {
    provider: "jira",
    args: z.object({}),
    spec: { name: "jira_mine", description: "Lists the person's open Jira issues.", args: "{}" },
  },
  jira_projects: {
    provider: "jira",
    args: z.object({}),
    spec: {
      name: "jira_projects",
      description: "Lists Jira projects (keys and names).",
      args: "{}",
    },
  },
  jira_transitions: {
    provider: "jira",
    args: z.object({ issue_key: jiraKey }),
    spec: {
      name: "jira_transitions",
      description: "Lists the moves (transitions) available for a Jira issue.",
      args: '{"issue_key": string}',
    },
  },
  jira_create_issue: {
    provider: "jira",
    proposes: true,
    args: z.object({
      project_key: z.string().regex(/^[A-Z][A-Z0-9_]{0,19}$/),
      summary: z.string().trim().min(1).max(255),
      description: z.string().max(20_000).default(""),
      issue_type: z.string().trim().min(1).max(50).default("Task"),
    }),
    spec: {
      name: "jira_create_issue",
      description: "Proposes a new Jira issue (NOT created until approved).",
      args: '{"project_key": string, "summary": string, "description"?: string, "issue_type"?: string}',
    },
  },
  jira_transition: {
    provider: "jira",
    proposes: true,
    args: z.object({ issue_key: jiraKey, transition_id: z.string().regex(/^\d{1,10}$/) }),
    spec: {
      name: "jira_transition",
      description:
        "Proposes moving a Jira issue with a transition id from jira_transitions (NOT moved until approved).",
      args: '{"issue_key": string, "transition_id": string}',
    },
  },
} satisfies Record<string, AppTool>;

export type AppToolName = keyof typeof APP_TOOLS;
export const APP_TOOL_NAMES = Object.keys(APP_TOOLS) as AppToolName[];

export function isAppTool(name: string): name is AppToolName {
  return Object.hasOwn(APP_TOOLS, name);
}

/** The tools for the apps this person has connected. */
export function appToolsFor(connected: ReadonlySet<string>): AppToolName[] {
  return APP_TOOL_NAMES.filter((n) => connected.has(APP_TOOLS[n].provider));
}

export async function runAppRead(
  set: AppToolset,
  userId: string,
  name: AppToolName,
  raw: unknown,
): Promise<unknown> {
  const a = APP_TOOLS[name].args.parse(raw) as Record<string, string>;
  switch (name) {
    case "drive_search":
      return (await set.drive.list(userId, a.query ? { query: a.query } : {})).items;
    case "sheets_find":
      return (await set.sheets.list(userId, a.query ? { query: a.query } : {})).items;
    case "sheet_read":
      return set.sheets.read(userId, { spreadsheetId: a.spreadsheet_id!, sheet: a.sheet! });
    case "docs_find":
      return (await set.docs.list(userId, a.query ? { query: a.query } : {})).items;
    case "doc_read": {
      const doc = await set.docs.read(userId, a.document_id!);
      return { ...doc, text: doc.text.slice(0, 8_000) };
    }
    case "meet_recent":
      return (await set.meet.recent(userId)).items;
    case "slack_channels":
      return (await set.slack.channels(userId)).items;
    case "slack_read":
      return (await set.slack.history(userId, a.channel_id!)).items;
    case "github_mine":
      return (await set.github.mine(userId, (a.kind as "issues" | "prs") ?? "issues")).items;
    case "jira_mine":
      return (await set.jira.mine(userId)).items;
    case "jira_projects":
      return (await set.jira.projects(userId)).items;
    case "jira_transitions":
      return (await set.jira.transitions(userId, a.issue_key!)).items;
    default:
      throw new ValidationError("not a reading tool", "That tool only proposes.");
  }
}

/** A proposal: what the card shows, and the exact call Corsair will hold. */
export type AppProposal = {
  provider: AppProvider;
  operation: AppToolName;
  title: string;
  lines: { label: string; value: string }[];
  body: string | null;
  endpoint: string;
  args: Record<string, unknown>;
};

export async function planAppProposal(
  set: AppToolset,
  userId: string,
  name: AppToolName,
  raw: unknown,
): Promise<AppProposal> {
  const a = APP_TOOLS[name].args.parse(raw) as Record<string, unknown>;
  const base = { provider: APP_TOOLS[name].provider, operation: name };
  switch (name) {
    case "sheet_append_row": {
      const input = {
        spreadsheetId: String(a.spreadsheet_id),
        sheet: String(a.sheet),
        values: a.values as string[],
      };
      const { endpoint, args } = set.sheets.appendCall(input);
      return {
        ...base,
        title: "Row to add in Google Sheets",
        lines: [
          { label: "Sheet", value: input.sheet },
          { label: "Values", value: input.values.join("  |  ") },
        ],
        body: null,
        endpoint,
        args,
      };
    }
    case "doc_create": {
      const input = { title: String(a.title), markdown: String(a.markdown) };
      const { endpoint, args } = set.docs.createCall(input);
      return {
        ...base,
        title: "Document to create in Google Docs",
        lines: [{ label: "Title", value: input.title }],
        body: input.markdown.slice(0, 4_000),
        endpoint,
        args,
      };
    }
    case "meet_create": {
      const { endpoint, args } = set.meet.createCall();
      return { ...base, title: "Google Meet link to make", lines: [], body: null, endpoint, args };
    }
    case "slack_post": {
      // The channel must be one the person sees; its name goes on the card.
      const { items } = await set.slack.channels(userId);
      const channel = items.find((c) => c.id === a.channel_id);
      if (!channel)
        throw new ValidationError("unknown channel", "That Slack channel isn't one of yours.");
      const { endpoint, args } = set.slack.postCall({ channel: channel.id, text: String(a.text) });
      return {
        ...base,
        title: "Message to post in Slack",
        lines: [{ label: "Channel", value: `#${channel.name}` }],
        body: String(a.text),
        endpoint,
        args,
      };
    }
    case "github_create_issue": {
      const input = { repo: String(a.repo), title: String(a.title), body: String(a.body ?? "") };
      const { endpoint, args } = set.github.createIssueCall(input);
      return {
        ...base,
        title: "Issue to open on GitHub",
        lines: [
          { label: "Repository", value: input.repo },
          { label: "Title", value: input.title },
        ],
        body: input.body || null,
        endpoint,
        args,
      };
    }
    case "jira_create_issue": {
      const input = {
        projectKey: String(a.project_key),
        summary: String(a.summary),
        description: String(a.description ?? ""),
        issueType: String(a.issue_type ?? "Task"),
      };
      const { endpoint, args } = set.jira.createCall(input);
      return {
        ...base,
        title: "Issue to create in Jira",
        lines: [
          { label: "Project", value: input.projectKey },
          { label: "Type", value: input.issueType },
          { label: "Summary", value: input.summary },
        ],
        body: input.description || null,
        endpoint,
        args,
      };
    }
    case "jira_transition": {
      const key = String(a.issue_key);
      const { items } = await set.jira.transitions(userId, key);
      const move = items.find((t) => t.id === a.transition_id);
      if (!move)
        throw new ValidationError(
          "transition not offered",
          `That move isn't available for ${key}.`,
        );
      const { endpoint, args } = set.jira.transitionCall({ key, transitionId: move.id });
      return {
        ...base,
        title: "Jira issue to move",
        lines: [
          { label: "Issue", value: key },
          { label: "Move to", value: move.name },
        ],
        body: null,
        endpoint,
        args,
      };
    }
    default:
      throw new ValidationError("not a proposing tool", "That tool only reads.");
  }
}

/** After approval: what the card says, and the History line. */
export function appOutcome(
  p: Pick<AppProposal, "operation" | "lines">,
  result: unknown,
): {
  message: string;
  history: string;
} {
  const line = (label: string) => p.lines.find((l) => l.label === label)?.value ?? "";
  switch (p.operation) {
    case "sheet_append_row":
      return {
        message: "Row added.",
        history: `Added a row to the sheet “${line("Sheet")}” (approved in the assistant)`,
      };
    case "doc_create": {
      const id = str(result, "documentId");
      const url = id ? `https://docs.google.com/document/d/${id}/edit` : "";
      return {
        message: url ? `Created: ${url}` : "Created.",
        history: `Created the document “${line("Title")}” (approved in the assistant)`,
      };
    }
    case "meet_create": {
      const { url } = meetLink(result);
      return {
        message: `Your meeting link: ${url}`,
        history: "Made a Google Meet link (approved in the assistant)",
      };
    }
    case "slack_post":
      slackOk(result);
      return {
        message: `Posted in ${line("Channel")}.`,
        history: `Posted a message in ${line("Channel")} (approved in the assistant)`,
      };
    case "github_create_issue": {
      const { number, url } = githubIssueResult(result);
      return {
        message: url ? `Opened #${number}: ${url}` : `Opened #${number}.`,
        history: `Opened issue #${number} in ${line("Repository")}: “${line("Title")}” (approved in the assistant)`,
      };
    }
    case "jira_create_issue": {
      const key = str(result, "key") ?? "the issue";
      return {
        message: `Created ${key}.`,
        history: `Created ${key} in Jira: “${line("Summary")}” (approved in the assistant)`,
      };
    }
    case "jira_transition":
      return {
        message: `Moved ${line("Issue")} to “${line("Move to")}”.`,
        history: `Moved ${line("Issue")} to “${line("Move to")}” (approved in the assistant)`,
      };
    default:
      return { message: "Done.", history: "Did something in an app (approved in the assistant)" };
  }
}
