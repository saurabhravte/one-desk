# Setup from scratch

> Status: 2026-12-07. Valid from T1.3 (setup.sh + .env.example). Steps marked **(after T1.x)** change when that Phase 1 task lands; this file is updated with it.

## 1. Install the tools (once per computer)

| Tool | Version | How |
|---|---|---|
| Git | any recent | git-scm.com (Windows: includes **Git Bash**, needed for `setup.sh`) |
| Node.js | **26.14.0 LTS** | nodejs.org installer, or a version manager (Windows: `nvm-windows` / `fnm`; macOS/Linux: `fnm` / `nvm`) |
| pnpm | **12.26.0** | `npm i -g pnpm@12.26.0` (Node 25+ no longer ships Corepack, so `corepack enable` won't work) |
| Docker Desktop | any recent | needed for Postgres (from T1.11 it runs `pgvector/pgvector:pg17`) |
| ngrok | any recent | for Corsair deliveries (Phase 2) and webhook testing |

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

## 3. Favicon and fonts

Nothing to do: the icon is `apps/web/app/icon.svg` (Phase 9) and Manrope ships in `apps/web/app/fonts/` (T1.6).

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
| OpenAI (+ optional Gemini, Anthropic) | Phase 5 | Your own key for testing (§7c); optionally an app key for Pro users |
| Razorpay | Phase 7 (T7.5b) | KYC-verified account with Subscriptions; test keys `rzp_test_…` |
| ngrok | Phase 2 | Authtoken (`ngrok config add-authtoken …`); tunnels the Hub's deliveries to your API |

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

### 7b. Corsair (Connect apps, Phase 2)

Without these keys OneDesk still runs; the Connect apps page says connecting isn't set up.

1. Create a project at the Corsair Hub. Copy its development key (`ck_dev_…`) into `CORSAIR_API_KEY` and its signing secret into `CORSAIR_SIGNING_SECRET`.
2. Make a key-encryption key and put it in `CORSAIR_KEK` (it must differ from `ENCRYPTION_KEY`):
   ```bash
   openssl rand -base64 32
   ```
3. In the Hub project settings, set the **redirect / return URL** to `http://localhost:3000/app/integrations/return` (production: `https://<your web domain>/app/integrations/return`). Every connection comes back through this page. (OneDesk also sends it with each connect request.)
4. The Hub has to reach your API. Start a tunnel in a second terminal and copy its `https://…` address:
   ```bash
   ngrok http 8000
   ```
   Put `https://<id>.ngrok-free.app/api/corsair` in `CORSAIR_DELIVERY_URL`. On a free plan the address changes each time ngrok restarts; update `.env` and restart `pnpm dev`. (Corsair's own built-in tunnel is switched off on purpose.)
5. `CORSAIR_OAUTH_MODE=managed` uses Corsair's Google app, which is right for development. Before launch, decide whether to switch to your own Google app (`byo`), which needs Google's verification for Gmail (TRACKER, "Blocked / to verify").
6. Restart `pnpm dev`, open **Connect apps** and connect Gmail. You should come back to OneDesk with Gmail showing **Connected** and your address.
7. Open **Inbox**. OneDesk copies the last 90 days of mail in the background (a job inside the API; it needs `JOBS_ENABLED=true`, the default), so the first visit may say "Bringing in your mail…" for a few minutes. Archive something, then press **Undo**, to check that changes reach Gmail.
8. Open a message, press **Reply**, attach a small file, then **Preview & send** → **Send**. Press **Undo** once (the reply comes back in the editor), then send it for real. It goes after the undo window (10 seconds unless changed in user settings) and should arrive in Gmail in the same conversation. Sending needs the job runner, so it says "We couldn't schedule the send" when `JOBS_ENABLED=false`.
9. Connect **Google Calendar** the same way, then open **Calendar**. The first visit may say "Bringing in your calendar…" while OneDesk copies 30 days back and 180 ahead. Check that this week matches Google (recurring meetings, all-day events, a meeting you declined struck through), switch to **Month** and reload the page: it should stay on Month.
10. Click an empty half-hour, type a title, add a guest (an address you can read), keep **Add Google Meet video call** on and press **Save and invite**. The guest should get Google's invitation with the Meet link. Open the event, **Edit** the time (the guest gets an update), then **Delete** it (the guest gets the cancellation) and press **Undo** once to see it come back.

11. **Other apps (Phase 6).** Open **Apps** in the menu. Each app (Drive, Sheets, Docs, Meet, Slack, GitHub, Jira) shows **Set up** until connected; open it and press **Connect**: the same three steps, with Slack, GitHub or Atlassian showing the Allow page instead of Google. In the Corsair Hub, these apps must be switched on for your project (managed mode works for development). Then try: search Drive; open a sheet and add a row (it asks first); post in a Slack channel you've joined; open a GitHub issue in a repository you can write to; move one of your Jira issues. In **Assistant**, ask "Post 'standup at 10:30' in #general": a card appears and nothing is posted until you approve it.

Production: use a `ck_prod_…` key, leave `CORSAIR_DELIVERY_URL` empty and register `https://<your API domain>/api/corsair` as the delivery URL in the Hub dashboard.

`pnpm install` says Corsair's install script was skipped. That's intended: it only downloads the tunnel program we don't use (`pnpm-workspace.yaml`, `allowBuilds`).

### 7c. Your AI key and the built-in AI (Phase 5)

1. Get an OpenAI key at https://platform.openai.com/api-keys (it starts with `sk-`).
2. In OneDesk open **Settings → Your AI key** (`/app/settings/ai-key`), paste it, press **Check key** (it should say "Key works"), then **Save**. The page then shows `•••• ` and the last four characters, and "OneDesk is using your OpenAI key".
3. Optional, for Pro people without their own key: put the app's Gemini key in the root `.env` as `GEMINI_API_KEY=AIza…` (`AI_APP_PROVIDER=gemini` is the default; the model is `gemini-3.5-flash-lite` unless `AI_MODEL_DEFAULT` says otherwise), then restart the API. Make the key in a Google Cloud project **with billing turned on**: on Gemini's free tier Google may have people review prompts, and these contain your users' email. To use OpenAI instead, set `AI_APP_PROVIDER=openai` and `OPENAI_API_KEY=sk-…`. An `AI_MODEL_DEFAULT` from the other provider stops the API at start with a message saying so; delete the line to use the default. Until billing exists (Phase 7) you can make yourself Pro with `UPDATE users SET plan = 'pro' WHERE email = 'you@example.com';` in your database.
4. Gemini and Claude keys need Pro; on Free their tabs show "Available on Pro".
5. With Gmail connected and the API's job runner on (`JOBS_ENABLED=true`), new mail gets a priority within seconds of the next sync; open a conversation and use the Priority menu to change it.
6. Open **Assistant** and try "Invite <another address of yours> to a 30-minute call tomorrow at 10 and email them the agenda". Two previews appear and nothing is sent yet. Approve each (a confirmation asks first): the invitation (with a Meet link) and the email arrive. The assistant asks at most 2 questions in a row (`AI_MAX_FOLLOWUPS`, at most 3).

### 7e. Razorpay (Plan and billing, Phase 7)

Without these settings OneDesk runs on Free and the billing page says upgrading isn't set up.

1. Create a Razorpay account and switch the Dashboard to **Test mode**. Under **Account & Settings → API keys** generate a key: put the Key Id (`rzp_test_…`) in `RAZORPAY_KEY_ID` and the secret in `RAZORPAY_KEY_SECRET`.
2. **Subscriptions → Plans → Create plan**: monthly, ₹499 (the Pro price in `plan_limits`). Copy its id (`plan_…`) into `RAZORPAY_PRO_PLAN_ID`.
3. **Account & Settings → Webhooks → Add**: URL `https://<your ngrok address>/webhooks/razorpay` (the same tunnel as §7b, but without `/api/corsair`), a secret you choose (put it in `RAZORPAY_WEBHOOK_SECRET`), and the events `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`. Test mode asks for the OTP `754081` when saving.
4. Restart `pnpm dev`, open **Settings → Plan and billing**, press **Upgrade to Pro** and pay with a Razorpay test card or UPI id. The page says "Activating Pro…" and switches to Pro within a minute, when the webhook arrives. **Cancel Pro…** keeps Pro until the paid month ends.
5. Production: live keys (`rzp_live_…`, the app refuses test keys in production), a live plan, and the webhook at `https://<your API domain>/webhooks/razorpay`.

To try admin features (changing a feature request's status), make yourself an admin: `UPDATE users SET role = 'admin' WHERE email = 'you@example.com';`.

### 7f. Live updates and search (Phase 8)

Everything here uses the same ngrok tunnel as §7b; one tunnel serves Corsair, Clerk and Razorpay. Plan 10 minutes.

1. Keep `ngrok http 8000` running and `CORSAIR_DELIVERY_URL` pointing at it (§7b step 4), then `pnpm db:migrate` (Phase 8 adds migrations 0020–0021) and `pnpm dev`.
2. Open OneDesk with Gmail connected and leave the **Inbox** open. From another account (or your phone), send yourself an email. It should appear within about 5 seconds without reloading. In the API terminal you'll see `gmail-sync` run; nothing of the email is logged.
3. Open a second tab, archive a conversation in Gmail itself and watch both tabs update. Close the laptop lid for a minute and open it again: OneDesk catches up by itself (it asks the server to check Gmail and Calendar whenever the live connection starts).
4. In Google Calendar, add an event for tomorrow. **Calendar** and the dashboard's Upcoming meetings update by themselves.
5. **Assistant:** ask anything; the reply appears as it's written.
6. **Search** (`/` or the Search item): type `invoice` and press Enter. With an OpenAI or Gemini key saved (or Pro), results found by meaning appear once your mail has been embedded (a background job, `embed-new`, a few minutes after the import). Try **From**, the dates, **Has attachment** and a **Label**: results say whether they came from Words, Meaning or Gmail. With only a Claude key, a note says meaning search needs OpenAI or Gemini.
7. Optional: `pnpm bench:search` fills a throwaway user with 50,000 emails, times 40 searches and deletes them again (about 2 minutes; expect p95 well under 1 s).

If new mail doesn't appear by itself: check that the tunnel is up and `CORSAIR_DELIVERY_URL` matches it, that the API log shows no "Push notification handling failed" errors, and that `JOBS_ENABLED` isn't `false`. Reloading always shows the latest (it syncs when the app opens).

## 7d. Signed in, but sent back to the sign-in page

**First run `pnpm auth:check`.** It checks the root `.env` against your Clerk app (issuer, signing key, secret key, audience, your clock, WEB_URL), prints ✓ or ✗ for each, and says what to change. It never prints a key.

The web signs you out only when Clerk itself has no session. If Clerk has one but the API refuses it, you stay signed in and see "You're signed in, but OneDesk's server didn't accept it…". The API terminal then prints `Session token rejected` with a `reason` and a `hint`:

1. **Address.** Open the app at the address in `WEB_URL` in `apps/api/.env` (normally `http://localhost:3000`). If port 3000 was busy, Next starts on 3001 and every sign-in is refused: stop the other program on 3000, or set `WEB_URL` to the new address and restart the API. `localhost` and `127.0.0.1` both work in development.
2. **Clock.** Windows: Settings → Time & language → Date & time → turn on "Set time automatically", then press "Sync now". Clerk's tokens live 60 seconds, so a clock a few seconds off is enough to break sign-in.
3. **Keys.** `CLERK_JWT_KEY` and `CLERK_ISSUER` (API) and `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` / `CLERK_SECRET_KEY` (web) must all come from the same Clerk application (§4).
4. After fixing, sign out (avatar menu → Log out), clear the site's cookies for `localhost` if needed, and sign in again.

## 8. Daily workflow

```bash
git pull
pnpm install           # after any dependency change
pnpm check-types && pnpm lint
pnpm dev
git add -p && git commit -m "feat(<module>): …" && git push
```

After every task: update `TRACKER.md` and `MEMORY.md` (RULES §0).

## 9. Browser tests (E2E) and screenshots

The Playwright tests run in Chrome against a production build of the web app.

1. Once: `pnpm --filter web exec playwright install chromium` (or set `E2E_CHROME_PATH` in `.env` to your installed Chrome, e.g. `C:\Program Files\Google\Chrome\Application\chrome.exe`).
2. `pnpm --filter web build`, then `pnpm e2e`. It starts the site on port 3100 (or uses one already running there). The 13 public tests always run: content, keyboard, theme, reduced motion, accessibility with colour contrast, phone widths, security headers, no secrets in the JavaScript.
3. Signed-in flows: in Clerk → Users, create a test user with a password (not your real account). Add `E2E_CLERK_USER_EMAIL=` and `E2E_CLERK_USER_PASSWORD=` to `.env`, start the API (`pnpm dev` in another terminal, Google connected for that user), and run `pnpm e2e` again. Add `E2E_ASSISTANT=1` to also spend one assistant reply.
4. Screenshots: `pnpm e2e:screenshots` saves the app and public pages, light and dark, to `docs/screenshots/`. They show the test user's real mail: look before you share or commit them.

If a test fails, `test-results/` (git-ignored) has a trace: `pnpm --filter web exec playwright show-trace <path>/trace.zip`.
