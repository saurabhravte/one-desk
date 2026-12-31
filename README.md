<div align="center">

<img src="apps/web/app/icon.svg" width="72" alt="OneDesk logo" />

# OneDesk

**All your work, one calm desk.**

Gmail, Google Calendar and your other work tools in one place, with an AI assistant that
asks before it acts.

![Node](https://img.shields.io/badge/node-26-339933?logo=nodedotjs&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-12-F69220?logo=pnpm&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![tRPC](https://img.shields.io/badge/tRPC-11-2596BE?logo=trpc&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17%20%2B%20pgvector-4169E1?logo=postgresql&logoColor=white)

**[Live app](https://onedeskk.vercel.app)** · [Source](https://github.com/saurabhravte/one-desk) ·
[Report a bug](https://github.com/saurabhravte/one-desk/issues)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/home-dark.png" />
  <img src="assets/home-light.png" alt="OneDesk home page: the assistant proposes moving an event and sending an email, and waits for approval" />
</picture>

</div>

---

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Connecting services](#connecting-services)
- [Scripts](#scripts)
- [Testing](#testing)
- [Security](#security)
- [Deployment](#deployment)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)

## Features

- **Inbox sorted by importance.** Gmail with AI priority (Important, Normal, Later),
  threads, replies with attachments, archive, labels, and *undo send*.
- **Calendar.** Week and month views of Google Calendar. Create, edit and delete events,
  invite guests and add Google Meet links.
- **An assistant that asks first.** Ask in plain words ("Move my review with Arjun to
  Friday and let him know"). Every email, event or app change appears as a preview card,
  and nothing happens until you approve it.
- **Every change can be undone.** History lists what you and the assistant did, with an
  activity chart and one-click undo.
- **Search by words, by meaning and through Gmail.** Full-text search, semantic search
  with pgvector embeddings, and Gmail's own search, with filters for sender, dates,
  attachments and labels.
- **Apps hub.** Google Drive, Docs, Sheets and Meet, Slack, GitHub and Jira, connected
  through Corsair.
- **Live updates.** New mail and calendar changes appear within seconds (Gmail push via
  Google Pub/Sub, streamed to the browser over server-sent events).
- **Bring your own AI key.** OpenAI, Google Gemini or Anthropic Claude. Keys are encrypted
  with AES-256-GCM and never shown again. Pro users without a key get the built-in AI
  (Gemini) within a daily limit.
- **Free and Pro plans** with Razorpay subscriptions, usage limits and payment history.
- **Polished and accessible.** Light and dark themes, keyboard shortcuts, works on phones,
  screen-reader tables for every chart, and colour contrast checked in tests.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/charts-dark.png" />
  <img src="assets/charts-light.png" alt="Charts from the How it works page: hours in email per week, inbox by importance, and assistant suggestions" />
</picture>

## Tech stack

| Area | Technology |
|---|---|
| Web | [Next.js 16](https://nextjs.org) (public pages and sign-in) and a [TanStack Router](https://tanstack.com/router) app under `/app`, [React 19](https://react.dev), [TanStack Query](https://tanstack.com/query) |
| UI | [Tailwind CSS 4](https://tailwindcss.com), [shadcn/ui](https://ui.shadcn.com), [EvilCharts](https://evilcharts.com) (Recharts), [Iconoir](https://iconoir.com), [SVGL](https://svgl.app) brand logos, [Motion](https://motion.dev) |
| API | [Express 5](https://expressjs.com) and [tRPC 11](https://trpc.io), also served as REST with an OpenAPI document ([trpc-to-openapi](https://github.com/mcampa/trpc-to-openapi), [Scalar](https://scalar.com) docs) |
| Data | [PostgreSQL 17](https://www.postgresql.org) with [pgvector](https://github.com/pgvector/pgvector), [Drizzle ORM](https://orm.drizzle.team), row-level security on every user table |
| Jobs | [pg-boss](https://github.com/timgit/pg-boss) (mail import, sync, embeddings, scheduled sends) |
| Auth | [Clerk](https://clerk.com): email and password, and Google sign-in. JWT verified on every API request |
| Integrations | [Corsair](https://corsair.dev) for Google Workspace, Slack, GitHub and Jira |
| AI | OpenAI, Google Gemini and Anthropic Claude through their REST APIs |
| Billing | [Razorpay](https://razorpay.com) Subscriptions |
| Tooling | [Turborepo](https://turbo.build), [pnpm](https://pnpm.io), TypeScript 6 (strict), [Vitest](https://vitest.dev), [Playwright](https://playwright.dev), ESLint, Prettier |

## Architecture

```mermaid
flowchart LR
  Browser["Browser<br/>Next.js + TanStack Router SPA"]
  API["API<br/>Express + tRPC / REST"]
  DB[("PostgreSQL + pgvector<br/>row-level security")]
  Jobs["Background jobs<br/>pg-boss"]
  Clerk["Clerk"]
  Corsair["Corsair<br/>Gmail, Calendar, Drive, Slack,<br/>GitHub, Jira…"]
  AI["AI providers<br/>OpenAI · Gemini · Claude"]
  Pay["Razorpay"]

  Browser -- "tRPC (bearer JWT)" --> API
  API -- "live updates (SSE)" --> Browser
  Browser -- "sign-in" --> Clerk
  API --> DB
  Jobs --> DB
  API --> Corsair
  API --> AI
  API --> Pay
  Clerk -- "webhooks" --> API
  Corsair -- "webhooks" --> API
  Pay -- "webhooks" --> API
```

- **One API for every client.** The API accepts bearer tokens only, so a future mobile app
  can use the same tRPC client or the REST endpoints.
- **The database enforces tenant isolation.** Each request runs as a restricted Postgres
  role with the user's id set for row-level security. Webhooks and jobs use a separate
  system role.
- **Realtime.** Postgres `LISTEN/NOTIFY` carries only a user id and a topic. The API turns
  that into a server-sent event, and the browser refetches what changed.

## Project structure

```
one-desk/
├── apps/
│   ├── web/                 # Next.js site + the signed-in app (TanStack Router under /app)
│   └── api/                 # Express server: tRPC, REST/OpenAPI, webhooks, live stream, jobs
├── packages/
│   ├── services/            # Business logic: mail, calendar, AI, search, billing, history…
│   ├── trpc/                # tRPC routers and the typed client
│   ├── database/            # Drizzle schema, migrations, roles, RLS policies, seeds
│   ├── logger/              # Structured logging that never records secrets
│   ├── eslint-config/       # Shared lint rules
│   └── typescript-config/   # Shared tsconfig presets
├── assets/                  # Screenshots used in this README
├── docker-compose.yml       # Postgres 17 + pgvector for local development
├── setup.sh                 # One-command local setup
└── .env.example             # Every setting, documented
```

## Getting started

### Prerequisites

| Tool | Version |
|---|---|
| [Node.js](https://nodejs.org) | 26 |
| [pnpm](https://pnpm.io) | 12.26 (`npm i -g pnpm@12.26.0`) |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | any recent (runs Postgres) |
| [Git](https://git-scm.com) | any recent (on Windows, Git Bash runs `setup.sh`) |
| [ngrok](https://ngrok.com) | optional, to receive webhooks locally |

On Windows, keep LF line endings: `git config --global core.autocrlf input`.

### Install and run

```bash
git clone https://github.com/saurabhravte/one-desk.git
cd one-desk
pnpm install
./setup.sh          # creates .env, starts Postgres, runs migrations and seeds
```

`setup.sh` is safe to run again. Without Docker, point `DATABASE_ADMIN_URL` at your own
Postgres 17 with pgvector 0.8 or later and run `./setup.sh --no-docker`.

Then add your Clerk keys to `.env` (see [Clerk](#clerk)) and start everything:

```bash
pnpm dev
```

| Service | URL |
|---|---|
| Web | http://localhost:3000 |
| API health | http://localhost:8000/health |
| API docs (development) | http://localhost:8000/docs |

If a required setting is missing or wrong, the API stops at start-up with a message
naming it.

## Configuration

All settings live in one root `.env`. Copy [`.env.example`](.env.example), which
documents every variable. Never commit `.env`. Only `NEXT_PUBLIC_*` values reach the
browser.

| Group | Variables | Required |
|---|---|---|
| URLs | `WEB_URL`, `BASE_URL`, `API_URL`, `NEXT_PUBLIC_API_URL` | Yes |
| Database | `DATABASE_URL`, `DATABASE_SYSTEM_URL`, `DATABASE_MIGRATION_URL`, `CORSAIR_DATABASE_URL` | Yes |
| Clerk | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_JWT_KEY`, `CLERK_ISSUER`, `CLERK_WEBHOOK_SIGNING_SECRET` | Yes |
| Encryption | `ENCRYPTION_KEY` (`openssl rand -base64 32`), `ENCRYPTION_KEY_VERSION` | Yes |
| Corsair | `CORSAIR_KEK`, `CORSAIR_API_KEY`, `CORSAIR_SIGNING_SECRET` (all or none) | For connected apps |
| Built-in AI | `AI_APP_PROVIDER` (`gemini`), `GEMINI_API_KEY` | For Pro's built-in AI |
| Billing | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PRO_PLAN_ID` (all or none) | For Pro upgrades |
| Realtime | `GOOGLE_PUBSUB_TOPIC` | For instant Gmail updates |

Optional features switch themselves off cleanly when their settings are empty. For
example, the Connect apps page says connecting isn't set up yet.

## Connecting services

### Clerk

In the [Clerk dashboard](https://dashboard.clerk.com):

1. Turn on **email address** (verified with an email code), **password**, and **first and
   last name**.
2. Add **Google** under SSO connections. A production instance needs your own Google OAuth
   credentials; a development instance uses Clerk's shared ones.
3. Set paths to `/sign-in` and `/sign-up`, and the after sign-out URL to `/`.
4. Copy the publishable key, secret key, **JWT public key (PEM)** and the **Frontend API
   URL** (`CLERK_ISSUER`) into `.env`.
5. Add a webhook to `https://<api-host>/webhooks/clerk` for `user.created`,
   `user.updated`, `user.deleted` and `session.created`, and copy its signing secret.

`pnpm auth:check` checks your `.env` against Clerk and says exactly what to fix.

### Corsair (Gmail, Calendar and other apps)

1. In the [Corsair console](https://corsair.dev/developers) (**Go to console**), create a
   project with the **Self-hosted (SDK)** runtime. Corsair Cloud projects issue `ck_cloud_`
   keys, which OneDesk doesn't use.
2. With the environment set to **Development**, copy the `ck_dev_…` key and its signing
   secret into `.env`.
3. Generate a separate key-encryption key for `CORSAIR_KEK` with `openssl rand -base64 32`.
   It must differ from `ENCRYPTION_KEY`.
4. Run `pnpm dev` and open the **Apps** page once, so the project registers with the Hub.
   Locally, the Hub reaches your API through Corsair's own tunnel, or through ngrok when
   `CORSAIR_DELIVERY_URL` is set to `https://<id>.ngrok-free.app/api/corsair`.

There's no return URL to set: the API sends people back to
`<WEB_URL>/app/integrations/return` by itself. Production is covered under
[Deployment](#deployment).

### AI

- **People's own keys:** added in the app under **Settings → Your AI key** (OpenAI on all
  plans, and Gemini and Claude on Pro). Each key is checked with the provider before it's
  saved.
- **Built-in AI for Pro:** set `GEMINI_API_KEY`. The default model is
  `gemini-3.5-flash-lite`. Use a key from a Google Cloud project **with billing enabled**,
  so prompts, which include people's email, aren't used to improve Google's products. To
  use OpenAI instead, set `AI_APP_PROVIDER=openai` and `OPENAI_API_KEY`.

### Razorpay

1. In [Razorpay](https://dashboard.razorpay.com) test mode, create API keys and a monthly
   **Pro** plan (₹499).
2. Add a webhook to `https://<api-host>/webhooks/razorpay` for the `subscription.*` events,
   with a secret of your choice.
3. Put the key id, key secret, webhook secret and plan id into `.env`. Production refuses
   test keys.

### Live Gmail updates

Create a Google Cloud Pub/Sub topic with a push subscription to the API, and set
`GOOGLE_PUBSUB_TOPIC=projects/<project>/topics/<topic>`. Without it, OneDesk still syncs
whenever the app opens.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Web, API and Drizzle Studio in watch mode |
| `pnpm build` | Production builds of every app |
| `pnpm lint` | ESLint, with zero warnings allowed |
| `pnpm check-types` | TypeScript across the monorepo |
| `pnpm test` | Unit and integration tests (needs Postgres) |
| `pnpm format` / `pnpm format:check` | Prettier |
| `pnpm db:generate` | Create a migration from schema changes |
| `pnpm db:migrate` | Apply migrations |
| `pnpm db:check` | Check that the schema and migrations match |
| `pnpm db:seed` | Seed reference data |
| `pnpm auth:check` | Check Clerk settings in `.env` |
| `pnpm bench:search` | Time search on 50,000 generated emails |
| `pnpm --filter web e2e` | Playwright browser tests |

## Testing

```bash
pnpm test -- --continue
```

- More than 1,200 tests across the web app, API, services, tRPC routers and database
  (Vitest).
- Database tests create their own `onedesk_test_*` databases through
  `TEST_DATABASE_ADMIN_URL`, which must be a Postgres superuser. With Docker that's
  `postgres://postgres:postgres@localhost:5432/postgres`.
- Row-level security, webhook signatures, encryption and rate limits are all covered by
  tests.

**Browser tests (Playwright):**

```bash
pnpm --filter web exec playwright install chromium   # once
pnpm --filter web build
pnpm --filter web e2e
```

Public pages are always tested: content, keyboard, themes, reduced motion, accessibility,
phone widths, security headers, and no secrets in the JavaScript. To test the signed-in
app, set `E2E_CLERK_USER_EMAIL` and `E2E_CLERK_USER_PASSWORD` for a Clerk **test** user.
`pnpm --filter web e2e:screenshots` saves light and dark screenshots of the app to
`apps/web/test-results/screenshots/` (git-ignored).

## Security

- **Authentication:** every API request carries a Clerk JWT that is verified for
  signature, issuer and expiry (and audience, when one is configured). User ids come only
  from the verified token, never from request input.
- **Tenant isolation:** Postgres row-level security is enabled and forced on every
  user-owned table.
- **Encryption:** stored secrets (people's AI keys, app credentials) use AES-256-GCM with
  the owner bound into the ciphertext, plus key versioning and rotation.
- **Webhooks:** Clerk, Corsair and Razorpay webhooks are signature-verified and processed
  once each.
- **Nothing happens without a yes:** the assistant only proposes. Sending, inviting and
  posting all wait for the person to confirm.
- **Logging:** no tokens, keys, passwords or email content are ever logged.
- **Hardening:** a strict Content-Security-Policy and security headers, per-user rate
  limits, and CORS limited to the web origin.

Found a vulnerability? Please report it privately to the maintainer rather than opening a
public issue.

## Deployment

The live app runs on free plans: the web app on [Vercel](https://vercel.com), the API on
[Render](https://render.com), and the database on [Neon](https://neon.com).

| Part | Host | Settings |
|---|---|---|
| Web | Vercel, root directory `apps/web` | Install `npx -y pnpm@12.26.0 install --frozen-lockfile`, build `npx -y pnpm@12.26.0 run build` |
| API | Render web service, repo root | Build `npx -y pnpm@12.26.0 install --frozen-lockfile --filter "@repo/api..." && npx -y pnpm@12.26.0 --filter @repo/api build`, start `NODE_ENV=production node apps/api/dist/index.js`, health check `/health`, `NODE_VERSION=26` |
| Database | Neon, Postgres 17 | Use the **direct** connection (host without `-pooler`), because live updates need `LISTEN/NOTIFY`. Add `?sslmode=verify-full` |

1. **Secrets:** generate new production values for `ENCRYPTION_KEY` and `CORSAIR_KEK`
   (`openssl rand -base64 32`), plus a strong password for each database role. Back them
   up: without them, stored keys and connections can't be read.
2. **Database:** with `DATABASE_ADMIN_URL` set to the Neon owner connection and the four
   `APP_*_PASSWORD` variables set, run `pnpm --filter @repo/database db:init`, then
   `db:migrate` and `db:seed`. `db:init` refuses the development passwords on a hosted
   database.
3. **Clerk:** a development instance works on a `*.vercel.app` address (limited to 100
   users). A production instance (`pk_live_`, `sk_live_`) needs a domain you own and your
   own Google OAuth credentials. Point the webhook at `https://<api-host>/webhooks/clerk`.
4. **API on Render:** set the database URLs, Clerk keys, encryption keys and
   `WEB_URL=https://<web-host>` (it must match the web address exactly; CORS allows only
   that origin). Don't set `NODE_ENV` as a variable, or the build skips the dev
   dependencies it needs.
5. **Web on Vercel:** set `NEXT_PUBLIC_API_URL=https://<api-host>/trpc` and the Clerk
   publishable and secret keys. `NEXT_PUBLIC_*` values are built into the page, so redeploy
   after changing them.
6. **Corsair:** in the console, switch the project to **Production**, register
   `https://<api-host>/api/corsair` as the delivery URL, and put the `ck_prod_` key, its
   signing secret and `CORSAIR_KEK` on the API. Don't set `CORSAIR_DELIVERY_URL` there.
7. **AI:** set `AI_APP_PROVIDER=gemini` and `GEMINI_API_KEY` from a billing-enabled
   project.
8. **Razorpay** (optional): live keys, a live plan, and the webhook pointing at your API.

Render's free plan sleeps after 15 minutes without traffic, and waking takes up to a
minute. The app handles that: the home and sign-in pages wake the API as soon as they
open, and the app shows "Waking up the server" and keeps retrying instead of failing.
To keep it awake during your busy hours, ping `https://<api-host>/health` every 14
minutes from a free scheduler such as [cron-job.org](https://cron-job.org), for about 10
hours a day. Don't ping around the clock: while the API is awake its job runner keeps
Neon awake too, and 24 hours a day uses up Neon's 100 free CU-hours by mid-month. Run
background jobs on one API instance only (`JOBS_ENABLED=false` on any others).

**Giving someone Pro by hand** (while Razorpay is off): in Neon's SQL Editor, run
`UPDATE users SET plan = 'pro' WHERE email = '<their email>';` after they've signed up.

## Troubleshooting

| Problem | Fix |
|---|---|
| Signed in, but sent back to sign-in | Run `pnpm auth:check`. Open the app at exactly `WEB_URL`, make sure the computer's clock is synced, and make sure all Clerk keys come from the same Clerk app. |
| Tests say "nothing is listening" or "wrong password" | Start Postgres with `docker compose up -d --wait postgresdb`. On Windows, a locally installed PostgreSQL service may be holding port 5432: stop it, or move Docker to another port with `POSTGRES_PORT`. |
| New mail doesn't appear by itself | Check that ngrok is running and matches `CORSAIR_DELIVERY_URL`, and that `JOBS_ENABLED` isn't `false`. Reloading always syncs. |
| `ERR_PNPM_IGNORED_BUILDS` on install | Approve the package on purpose with `pnpm approve-builds <package>`. |
| Deployed app says it can't reach the server | Open `https://<api-host>/health` (Render may be waking up). Check that `WEB_URL` on the API matches the site's address exactly, and that `NEXT_PUBLIC_API_URL` on Vercel ends in `/trpc`. |
| Corsair says to set up development first | Run the app locally once with the project's `ck_dev_` key and open the Apps page, then switch to Production. |

## Contributing

- Work happens on `main` in small [Conventional Commits](https://www.conventionalcommits.org)
  (`feat(mail): …`, `fix(auth): …`, `docs: …`).
- Before pushing, run `pnpm lint`, `pnpm check-types`, `pnpm test`, `pnpm format:check`
  and `pnpm db:check`.

---

<div align="center">

Built by [@saurabhravte](https://github.com/saurabhravte)

</div>
