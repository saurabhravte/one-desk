/**
 * GitHub (T6.6): your open issues and pull requests, create an issue (after a confirm).
 */
import { z } from "zod";
import { type AppClient, arr, obj, str } from "../apps/shared";

export const githubItemSchema = z.object({
  id: z.string(),
  number: z.number().int(),
  title: z.string(),
  repo: z.string(),
  url: z.string().nullable(),
  isPullRequest: z.boolean(),
  updatedAt: z.string().nullable(),
});
export const githubMineInputSchema = z.object({
  kind: z.enum(["issues", "prs"]).default("issues"),
});
export const githubMineOutputSchema = z.object({ items: z.array(githubItemSchema) });

export const repoSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/, {
    message: "Write the repository as owner/name.",
  });
export const githubCreateIssueInputSchema = z.object({
  repo: repoSchema,
  title: z
    .string()
    .trim()
    .max(256)
    .refine((t) => t.length > 0, { message: "Give the issue a title." }),
  body: z.string().max(20_000).default(""),
});
export const githubCreateIssueOutputSchema = z.object({
  number: z.number().int(),
  url: z.string().nullable(),
});

function repoOf(item: unknown): string {
  const url = str(item, "repositoryUrl") ?? str(item, "repository_url") ?? "";
  const m = /repos\/([^/]+\/[^/]+)$/.exec(url);
  return m?.[1] ?? "";
}

export default class GithubService {
  constructor(private readonly app: AppClient) { }

  /** Open issues or PRs you're involved in, most recently updated first. */
  async mine(userId: string, kind: "issues" | "prs" = "issues") {
    const out = await this.app.call(userId, "github", "search.issues", {
      q: `is:open ${kind === "prs" ? "is:pr" : "is:issue"} involves:@me archived:false`,
      sort: "updated",
      order: "desc",
      perPage: 30,
    });
    return {
      items: arr(out, "items")
        .map((i) => {
          const id = str(i, "id");
          const number = Number(str(i, "number"));
          if (!id || !Number.isInteger(number)) return null;
          const url = str(i, "htmlUrl") ?? str(i, "html_url");
          return {
            id,
            number,
            title: str(i, "title") ?? "",
            repo: repoOf(i),
            url: url?.startsWith("https://github.com/") ? url : null,
            isPullRequest: obj(i, "pullRequest") !== null || obj(i, "pull_request") !== null,
            updatedAt: str(i, "updatedAt") ?? str(i, "updated_at"),
          };
        })
        .filter((i) => i !== null),
    };
  }

  createIssueCall(input: z.infer<typeof githubCreateIssueInputSchema>) {
    const [owner, repo] = input.repo.split("/") as [string, string];
    return {
      endpoint: "issues.create",
      args: { owner, repo, title: input.title, ...(input.body ? { body: input.body } : {}) },
    };
  }

  async createIssue(userId: string, input: z.infer<typeof githubCreateIssueInputSchema>) {
    const { endpoint, args } = this.createIssueCall(input);
    const out = await this.app.call(userId, "github", endpoint, args);
    const result = githubIssueResult(out);
    await this.app.record(userId, {
      provider: "github",
      operation: "create_issue",
      source: "user",
      summary: `Opened issue #${result.number} in ${input.repo}: “${input.title}”`,
      entityId: `${input.repo}#${result.number}`,
    });
    return result;
  }
}

export function githubIssueResult(out: unknown) {
  const number = Number(str(out, "number"));
  const url = str(out, "htmlUrl") ?? str(out, "html_url");
  return {
    number: Number.isInteger(number) ? number : 0,
    url: url?.startsWith("https://github.com/") ? url : null,
  };
}