# OneDesk

A single desk for all your work tools: Gmail, Google Calendar, Drive, Docs, Sheets,
Slides, Meet, Slack, GitHub and Jira in one place, with an assistant that asks before it
acts.

- **Inbox** sorted by importance, with search by words, by meaning and through Gmail.
- **Calendar** in one week or month view, live as things change.
- **Assistant** in plain words: every email and change is shown as a preview first, and
  History can undo it afterwards. Bring your own OpenAI, Gemini or Claude key, or use Pro.
- **Apps hub** for Drive, Docs, Sheets, Meet, Slack, GitHub and Jira.
- **Plans**: Free and Pro (Razorpay).

## How it's built

| Part | What | Where |
|---|---|---|
| Web | Next.js 16 (public pages, sign-in) + a TanStack Router app under `/app` | `apps/web` |
| API | Express 5 + tRPC 11 (also REST via OpenAPI), pg-boss jobs | `apps/api` |
| Logic | Feature services (mail, calendar, AI, search, billing, …) | `packages/services` |
| API surface | tRPC routers and the client types | `packages/trpc` |
| Data | Drizzle + Postgres 16 + pgvector, row-level security for every user table | `packages/database` |
| Sign-in | Clerk (JWT verified on every request) | |
| Google and other apps | Corsair | |

Everything runs as one Turborepo with pnpm. The API takes bearer tokens only, so a
mobile app can use the same tRPC client or the REST API (ARCHITECTURE §17).

## Start here

Follow **[docs/SETUP.md](docs/SETUP.md)**: tools, accounts and keys, the `.env` file and
the first run, step by step. The short version, once `.env` is filled in:

```bash
pnpm install
docker compose up -d --wait postgresdb
pnpm db:migrate
pnpm dev            # web on :3000, API on :8000
```

## Everyday commands

| Command | Does |
|---|---|
| `pnpm dev` | Web and API with live reload |
| `pnpm check-types` · `pnpm lint` · `pnpm format:check` | Types, lint, formatting |
| `pnpm test` | Unit and integration tests (needs Postgres); add `-- --continue` on slower machines |
| `pnpm db:generate` / `pnpm db:migrate` / `pnpm db:check` | Migrations: create, apply, check for drift |
| `pnpm --filter web build` then `pnpm e2e` | Browser tests in Chrome (public pages; signed-in flows with a Clerk test user) |
| `pnpm e2e:screenshots` | Real screenshots, light and dark, into `docs/screenshots/` |
| `pnpm bench:search` | Search speed on 50,000 emails |
| `pnpm auth:check` | Checks the Clerk settings the API relies on |

## Documents

| File | For |
|---|---|
| [docs/PRD.md](docs/PRD.md) | What OneDesk does and why |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it fits together: layers, data, flows |
| [docs/SECURITY.md](docs/SECURITY.md) | Threat model, checks and the security review |
| [docs/DESIGN.md](docs/DESIGN.md) | Design system, pages and states |
| [docs/SETUP.md](docs/SETUP.md) | Setting up and running it |
| [TRACKER.md](TRACKER.md) | Every task, phase by phase, and what's still open |
| [MEMORY.md](MEMORY.md) | Decisions, gotchas and history |

## Contributing

Work happens on `main` in small Conventional Commits. Read `RULES.md` before changing
code; security rules (no secrets in logs, no client-supplied user ids, every webhook and
token verified, nothing sent without the person's say-so) are not optional.