/**
 * Jira (T6.7): your open issues, projects, create an issue and move one along
 * (both after a confirm).
 */
import { z } from "zod";
import { type AppClient, arr, obj, str } from "../apps/shared";
import { ValidationError } from "../utils/errors";

const issueKey = z
  .string()
  .trim()
  .regex(/^[A-Z][A-Z0-9_]{0,19}-\d{1,9}$/, { message: "That isn't a Jira issue key." });
const projectKey = z
  .string()
  .trim()
  .regex(/^[A-Z][A-Z0-9_]{0,19}$/, { message: "Choose a project." });

export const jiraIssueSchema = z.object({
  key: z.string(),
  summary: z.string(),
  status: z.string(),
  project: z.string(),
  priority: z.string().nullable(),
  url: z.string().nullable(),
});
export const jiraMineOutputSchema = z.object({ items: z.array(jiraIssueSchema) });
export const jiraProjectsOutputSchema = z.object({
  items: z.array(z.object({ key: z.string(), name: z.string() })),
});
export const jiraTransitionsInputSchema = z.object({ key: issueKey });
export const jiraTransitionsOutputSchema = z.object({
  items: z.array(z.object({ id: z.string(), name: z.string() })),
});
export const jiraCreateInputSchema = z.object({
  projectKey,
  summary: z
    .string()
    .trim()
    .max(255)
    .refine((t) => t.length > 0, { message: "Give the issue a summary." }),
  description: z.string().max(20_000).default(""),
  issueType: z.string().trim().min(1).max(50).default("Task"),
});
export const jiraCreateOutputSchema = z.object({ key: z.string(), url: z.string().nullable() });
export const jiraTransitionInputSchema = z.object({
  key: issueKey,
  transitionId: z.string().regex(/^\d{1,10}$/),
  /** Its name, for History and the confirm (the server checks it's offered). */
  transitionName: z.string().trim().max(100).optional(),
});
export const jiraTransitionOutputSchema = z.object({ ok: z.literal(true) });

/** https://<site>.atlassian.net/browse/KEY from an issue's `self` link. */
export function browseUrl(self: string | null, key: string): string | null {
  if (!self) return null;
  try {
    const u = new URL(self);
    return u.protocol === "https:" ? `${u.origin}/browse/${key}` : null;
  } catch {
    return null;
  }
}

export default class JiraService {
  constructor(private readonly app: AppClient) { }

  async mine(userId: string) {
    const out = await this.app.call(userId, "jira", "issues.search", {
      jql: "assignee = currentUser() AND resolution = Unresolved ORDER BY updated DESC",
      max_results: 30,
      fields: ["summary", "status", "priority", "project"],
    });
    return {
      items: arr(out, "issues")
        .map((i) => {
          const key = str(i, "key");
          if (!key) return null;
          const fields = obj(i, "fields");
          return {
            key,
            summary: str(fields, "summary") ?? "",
            status: str(obj(fields, "status"), "name") ?? "",
            project: str(obj(fields, "project"), "name") ?? "",
            priority: str(obj(fields, "priority"), "name"),
            url: browseUrl(str(i, "self"), key),
          };
        })
        .filter((i) => i !== null),
    };
  }

  async projects(userId: string) {
    const out = await this.app.call(userId, "jira", "projects.list", { max_results: 50 });
    return {
      items: arr(out, "values")
        .map((p) => {
          const key = str(p, "key");
          return key ? { key, name: str(p, "name") ?? key } : null;
        })
        .filter((p) => p !== null),
    };
  }

  async transitions(userId: string, key: string) {
    const out = await this.app.call(userId, "jira", "issues.getTransitions", {
      issue_id_or_key: key,
    });
    return {
      items: arr(out, "transitions")
        .map((t) => {
          const id = str(t, "id");
          return id ? { id, name: str(t, "name") ?? id } : null;
        })
        .filter((t) => t !== null),
    };
  }

  createCall(input: z.infer<typeof jiraCreateInputSchema>) {
    return {
      endpoint: "issues.create",
      args: {
        project_key: input.projectKey,
        summary: input.summary,
        issue_type: input.issueType,
        ...(input.description ? { description: input.description } : {}),
      },
    };
  }

  async create(userId: string, input: z.infer<typeof jiraCreateInputSchema>) {
    const { endpoint, args } = this.createCall(input);
    const out = await this.app.call(userId, "jira", endpoint, args);
    const key = str(out, "key") ?? "";
    await this.app.record(userId, {
      provider: "jira",
      operation: "create_issue",
      source: "user",
      summary: `Created ${key || "an issue"} in Jira: “${input.summary}”`,
      entityId: key,
    });
    return { key, url: browseUrl(str(out, "self"), key) };
  }

  transitionCall(input: { key: string; transitionId: string }) {
    return {
      endpoint: "issues.transition",
      args: { issue_id_or_key: input.key, transition_id: input.transitionId },
    };
  }

  async transition(userId: string, input: z.infer<typeof jiraTransitionInputSchema>) {
    // Only a move Jira offers for this issue right now.
    const offered = await this.transitions(userId, input.key);
    const move = offered.items.find((t) => t.id === input.transitionId);
    if (!move) {
      throw new ValidationError(
        "transition not offered",
        "That move isn't available for this issue any more.",
      );
    }
    const { endpoint, args } = this.transitionCall(input);
    await this.app.call(userId, "jira", endpoint, args);
    await this.app.record(userId, {
      provider: "jira",
      operation: "transition",
      source: "user",
      summary: `Moved ${input.key} to “${move.name}”`,
      entityId: input.key,
    });
    return { ok: true as const };
  }
}