# Setup from scratch

> Status: 2026-12-07. Valid from T1.3 (setup.sh + .env.example). Steps marked **(after T1.x)** change when that Phase 1 task lands; this file is updated with it.

## 1. Install the tools (once per computer)

| Tool | Version | How |
|---|---|---|
| Git | any recent | git-scm.com (Windows: includes **Git Bash**, needed for `setup.sh`) |
| Node.js | **26.14.0 LTS** | nodejs.org installer, or a version manager (Windows: `nvm-windows` / `fnm`; macOS/Linux: `fnm` / `nvm`) |
| pnpm | **12.26.0** | `npm i -g pnpm@12.26.0` (Node 25+ no longer ships Corepack, so `corepack enable` won't work) |
| Docker Desktop | any recent | needed for Postgres (from T1.11 it runs `pgvector/pgvector:pg17`) |
| ngrok | any recent | only for webhook testing (Phase 8) |

Check:

```bash
node -v    # v26.14.0
pnpm -v    # 12.26.0
git --version
docker --version
```

Windows only, once: keep LF line endings so Prettier and the shell scripts behave:

```bash
git config --global core.autocrlf input
```

## 2. Get the code (single branch: `main`)

Unzip the OneDesk repo zip (or `git clone` it from your GitHub). It contains the repo **with its full git history** on one branch, `main`. The folder name doesn't matter (e.g. `one-desk`):

```bash
cd one-desk
git log --oneline     # starter import → upgrade commits → docs commits
git status            # clean
```

Put it on GitHub (create an empty repo there first, no README):

```bash
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

From now on every change is a small Conventional Commit on `main` (`feat(gmail): …`, `fix(auth): …`, `docs: …`). No feature branches.

## 3. Copy the favicon from your original starter

`apps/web/app/favicon.ico` was not in the shared dump. Copy it from your original starter (optional: the app builds without it) and commit it: `git add apps/web/app/favicon.ico && git commit -m "chore(web): restore favicon"`. The fonts are no longer needed: Manrope ships in `apps/web/app/fonts/` (T1.6).

## 4. Install dependencies

```bash
pnpm install
```

pnpm 12 settings already in `pnpm-workspace.yaml`:
- `allowBuilds`: esbuild and @swc/core may run their install scripts (native binaries). A new package that needs a build script stops the install with `ERR_PNPM_IGNORED_BUILDS`; approve it deliberately with `pnpm approve-builds <pkg>` and commit the change.
- `minimumReleaseAgeExclude`: very new releases we pinned on purpose. pnpm holds back anything younger than its minimum release age unless listed there.
- `permissions`: the AI-agent "skills" bundled inside the tRPC packages are declined.

## 5. Check everything is green

```bash
pnpm check-types   # 6 packages
pnpm lint          # web + api, zero warnings allowed
```

## 6. Run the app

```bash
./setup.sh             # Git Bash or WSL on Windows
```

It is safe to run again. It:
1. creates `.env` from `.env.example` with a freshly generated `ENCRYPTION_KEY`;
2. links `.env` into every app and package (each loads its own copy; on Windows without symlink permission it copies, so re-run it after editing `.env`, or enable Developer Mode);
3. starts Postgres 17 + pgvector with docker compose and waits until it is healthy (roles and extensions are created on its first start);
4. runs the migrations and seeds reference data (daily quotes).

No Docker? Install Postgres 17 with pgvector ≥ 0.8 yourself, point `DATABASE_ADMIN_URL` in `.env` at it as a superuser, and run `./setup.sh --no-docker`.

Then set up Clerk (section 7a), paste its keys into `.env`, and start everything:

```bash
pnpm dev
```

- API: http://localhost:8000/health, docs at http://localhost:8000/docs
- Web: http://localhost:3000
- Drizzle Studio: printed in the terminal

If a required variable is missing or wrong, the API stops at start-up with a message naming it (for example `CLERK_ISSUER: Invalid URL`). `.env` files are git-ignored; never commit them.

### Tests

```bash
pnpm test   # needs Postgres running; reads TEST_DATABASE_ADMIN_URL from the root .env
```

Tests build their own `onedesk_test_*` databases with `TEST_DATABASE_ADMIN_URL`, which must be a Postgres **superuser**. With Docker that is `postgres://postgres:postgres@localhost:5432/postgres` (the default).

If tests say **"wrong password"** or **"nothing is listening"**:

- Is the container up? `docker compose ps` should show `postgresdb` as healthy; if not, `docker compose up -d --wait postgresdb`.
- **Windows:** a PostgreSQL installed with the Windows installer runs as a service on port 5432 with its own password, and answers instead of Docker. Either stop it (PowerShell as admin: `Get-Service postgresql*` then `Stop-Service <name>`, and set it to Manual), or move Docker to another port: set `POSTGRES_PORT=5433` in `.env`, change `:5432` to `:5433` in every database URL in `.env`, then `docker compose up -d --wait postgresdb` and `./setup.sh` again.
- **"The container name "/postgresdb" is already in use"** (older copies used that generic name, and so do other projects): OneDesk's container is now called `onedesk-postgres`. Pull the latest `docker-compose.yml`; the old container can stay (if it also publishes port 5432, stop it: `docker stop postgresdb`).
- One failing package stops the others: Turbo cancels the rest, so on Windows you see `Terminate batch job (Y/N)?` and "0 passed" for them. Fix the first error and run again.

## 7. Accounts you will need later

| Service | When | What to create |
|---|---|---|
| Clerk | Phase 1 (T1.18) | Application with Google + email/password; publishable/secret keys, JWT public key (PEM), issuer, webhook signing secret |
| Corsair Hub | Phase 2 | Project with a `ck_dev_…` key and signing secret; a `ck_prod_…` key for production |
| Google Cloud | Phase 8 (T8.1) | Pub/Sub topic + push subscription for Gmail realtime; OAuth app if Q22 = `byo` |
| OpenAI (+ optional Gemini, Anthropic) | Phase 5 | App key for Pro users |
| Razorpay | Phase 7 (T7.5b) | KYC-verified account with Subscriptions; test keys `rzp_test_…` |
| ngrok | Phase 8 | Authtoken |

### 7a. Clerk settings OneDesk relies on

In the Clerk dashboard for your application (development instance first, then production):

1. **User & authentication → Email, phone, username:** Email address **on** (required, used to sign in), **Verify at sign-up** with **Email verification code**. Phone and username **off**.
2. **User & authentication → Password:** on. Keep Clerk's "reject compromised passwords" on; minimum length 8 (our form asks for 8+ with a letter and a number).
3. **User & authentication → Personal information:** **First and last name on** (first name required, last name optional). The sign-up form sends both; the dashboard greets people by first name.
4. **SSO connections:** add **Google** for sign-in and sign-up. In production use your own Google OAuth credentials (Clerk's shared ones are for development only).
5. **Paths:** sign-in URL `/sign-in`, sign-up URL `/sign-up`, after sign-out `/`. OneDesk never uses Clerk's hosted pages (`.env` sets `NEXT_PUBLIC_CLERK_SIGN_IN_URL` / `_SIGN_UP_URL`).
6. **Sessions:** keep the default 60-second session token. Client trust (new-device check) can stay on; the sign-in page asks for the emailed code.
7. **API keys page:** copy the publishable key, secret key, **JWT public key (PEM)** and the **Frontend API URL** (that is `CLERK_ISSUER`, e.g. `https://xyz.clerk.accounts.dev`).
8. **Webhooks:** add an endpoint `https://<your-ngrok-or-api-host>/webhooks/clerk` with events `user.created`, `user.updated`, `user.deleted`, `session.created`; copy its signing secret (`whsec_…`) into `CLERK_WEBHOOK_SIGNING_SECRET`.
9. **Admin for API docs (optional):** to open `/docs` in production, set `role = 'admin'` on your row in `users` (SQL as `app_system` or the superuser). Then open `/docs?access_token=<your session token>`.

In development, Clerk's dev instances send a browser that has never visited the app through Clerk's own domain once (it sets a "dev browser" cookie). That is expected; production goes straight to `/sign-in`.

## 8. Daily workflow

```bash
git pull
pnpm install           # after any dependency change
pnpm check-types && pnpm lint
pnpm dev
git add -p && git commit -m "feat(<module>): …" && git push
```

After every task: update `TRACKER.md` and `MEMORY.md` (RULES §0).
