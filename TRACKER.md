# TRACKER

Statuses: **Todo** · **In progress** · **Done** · **Blocked**. Every task lists acceptance criteria (AC). Update after every task (RULES §0).

## Resolved questions (Q1–Q13: Revision 2, 2026-11-01 · Q14–Q17: defaults accepted 2026-12-07)

| # | Answer |
|---|---|
| Q1 | Name: **OneDesk — a single desk for all your work tools** |
| Q2 | Starter received (pasted); audited in ARCHITECTURE §14c |
| Q3 | Reference UI: "Your AI key" page; rest built simple for now |
| Q4 | Option A: allowlisted typed tools, no `run_script` |
| Q5 | Yes: reconciliation sync on app open and reconnect |
| Q6 | Yes: pg-boss |
| Q7 | Yes: tRPC subscriptions over SSE |
| Q8 | Default 2 follow-ups (cap 3) + confirmation dialog before sending |
| Q9 | Pro via Razorpay purchase, usage-metered |
| Q10 | Keep feature requests, anonymised |
| Q11 | My call: Scalar off in production by default, admin-only if enabled |
| Q12 | Yes: `exactOptionalPropertyTypes`, newest TypeScript that doesn't break tooling (6.0.3) |
| Q13 | App OpenAI key only for Pro users |
| Q14 | Pro ₹499/month, no annual plan; Pro daily caps 200 AI chat messages, 2,000 priority classifications, 5,000 embeddings (seeded in `plan_limits`, editable later) |
| Q15 | With their own key users may pick from an allowlist that includes larger models (they pay); the app key stays on GPT-4o mini / cheap models only. Claude BYOK is Pro-only like Gemini. Reference copy softened to "other models" |
| Q16 | Yes: distinct red only for destructive actions (Delete, Disconnect, Remove key): `#B3261E` light / `#F2B8B5` dark |
| Q17 | Seeded, curated public-domain quotes (authors who died before 1929), admin-editable; no AI-generated quotes |
| — | Git: work directly on `main`, no feature branches (2026-12-07) |
| Q18 | Connect return: Hub `redirectURL` → `GET /integrations/return` → stored, allowlisted `returnTo` |
| Q19 | Agent tools from core `buildCorsairTools({ operations: allowlist, tenantId })`; `@corsair-dev/mcp` not installed |
| Q20 | Corsair `encryptDataAtRest: true` |
| Q21 | Corsair `hub.tunnel: false`; one ngrok tunnel for Hub, Clerk and Razorpay |
| Q22 | `oauthMode: 'managed'` in development; production choice before launch (tracked below) |

## Open questions

None. Q18–Q22 were decided on 2026-12-07 ("use the defaults"); see the Resolved table.

## Integration support (Corsair)

| App | Corsair plugin | Status | Notes / fallback |
|---|---|---|---|
| Gmail | `@corsair-dev/gmail` 0.1.14 | Supported | Realtime needs Google Cloud Pub/Sub topic (T8.1) |
| Google Calendar | `@corsair-dev/googlecalendar` 0.1.11 | Supported | Meet links via `conferenceData.createRequest` |
| Google Meet | `@corsair-dev/googlemeet` 0.1.3 | **Package verified** (peer corsair ≥ 0.1.120); endpoints exercised in Phase 6; not in public catalog | Fallback: Meet links via Calendar `conferenceData` (already planned); records/transcripts dropped only if plugin fails — will ask first |
| Google Drive | `@corsair-dev/googledrive` 0.1.10 | Supported | |
| Google Sheets | `@corsair-dev/googlesheets` 0.1.11 | Supported | |
| Google Docs | `@corsair-dev/googledocs` 0.1.7 | **Package verified** (peer corsair ≥ 0.2.13); endpoints exercised in Phase 6; not in public catalog | Fallback: list/read Docs via Drive plugin (mimeType filter + export); create via Corsair custom plugin generator |
| Slack | `@corsair-dev/slack` 0.1.14 | Supported | |
| GitHub | `@corsair-dev/github` 0.1.24 | Supported | |
| Jira | `@corsair-dev/jira` 0.1.9 | Supported | |

## Step 0 — Planning

| ID | Task | Status | AC | Notes |
|---|---|---|---|---|
| T0.1 | Read Corsair docs (integrations, webhooks, search, MCP, caching) | Done | Findings in MEMORY | Plus inspected npm packages directly |
| T0.2 | Read Clerk docs (Next SDK, custom flows, Google, JWT templates, backend verify) | Done | | `verifyToken` has no `iss` option → own check |
| T0.3 | Read TanStack Router, EvilCharts, Iconoir, Drizzle, pgvector docs | Done | | Recharts 3 conflict; router CLI for Turbopack |
| T0.4 | Read `trpc-monorepo` starter fully | Done | Audit in ARCHITECTURE §14c, facts in MEMORY | Re-read 2026-12-07: starter does typecheck (Rev 2 note was wrong); resizable.tsx was incompatible with v4 (fixed) |
| T0.5 | Create PRD, ARCHITECTURE, DESIGN, SECURITY, MEMORY, RULES (+CLAUDE.md), TRACKER | Done | Files exist, cover every requirement | |
| T0.6 | User review of planning files | Done (rev 2) | Answers to Q1–Q13 applied | |
| T0.7 | Answers to Q14–Q17 | Done | Answers recorded | Defaults accepted 2026-12-07 |
| T0.8 | Step A sync: docs vs 2026-12-07 brief, version matrix refresh, Corsair 0.2 re-verification | Done | Contradictions fixed in docs; MEMORY matrix dated 2026-12-07; Q18–Q22 raised | Phase 1 starts on your "go" |

## Phase 1 — Foundation

| ID | Task | Status | AC | Notes |
|---|---|---|---|---|
| T1.1 | Starter cleanup: rename Streamyst / "Stream in Style" / "Media Forwarding" → OneDesk, tsup `noExternal` → `/^@repo\//` (no "Chai Forms" string exists) | **Done** | `grep -ri "streamyst\|teachyst\|stream in style\|media forwarding"` returns nothing; `node apps/api/dist/index.js` starts | Q1; tsup bundles all deps (`noExternal: [/^@repo\//, /.*/]`, `pg-native` external) because pnpm's isolated layout can't resolve workspace deps from apps/api/dist; dist starts and serves /health + /trpc |
| T1.2 | Remove custom Google OAuth (`clients/google-oauth.ts`, `getAuthenticationMethods`, supported-providers) | **Done** | No references remain; typecheck passes | Google OAuth client/env/model/route removed; `clients/clerk.ts` added (keeps the `clients/` folder; networkless `verifyClerkSessionToken`); services env now Clerk + WEB_URL; `auth` router empty until T1.22 |
| T1.3 | Fix `setup.sh`; add `.env.example` with every variable in ARCHITECTURE §16 | **Done** | Fresh clone → `./setup.sh` → `pnpm dev` works | `setup.sh` is bash: on Windows run it from Git Bash or WSL (docs/SETUP.md); `.env.example` lists every §22 variable grouped by phase; `setup.sh`: .env (+ generated ENCRYPTION_KEY), absolute symlinks (Windows fallback copy), docker compose --wait or `--no-docker` (db:init), migrate, seed; verified on a fresh clone |
| T1.4 | API env: `NODE_ENV` accepts development/test/production; zod-validated env in every `env.ts` | **Done** | Boot fails fast with clear message on missing var | api, logger and services env parsers throw a readable error naming each bad variable; NODE_ENV = development|test|production everywhere; api env adds WEB_URL, SCALAR_DOCS_ENABLED (dev on / prod off), TRUST_PROXY; logger default level per env (debug/error/info); Vitest in node packages; 6 env tests |
| T1.5 | Upgrade every dependency to the newest compatible version per MEMORY dependency matrix (TS 6.0.3, ESLint 9.39.5, zod-openapi 5.4.6, Node 26.14.0, pnpm 12.26.0…); Recharts 3 + migrate `chart.tsx`; fix `resizable.tsx` for react-resizable-panels v4; `@trpc/react-query` → `@trpc/tanstack-react-query` | **Done** | `pnpm check-types` (6/6), `pnpm lint`, api + web builds green; api smoke test (`/health`, `/trpc`, `/api`, `/openapi.json`, `/docs`) 200; no peer warnings | D8, D27, D28. Also: TS 6 tsconfig fixes, api ESLint config, react-hooks 7 fixes, `packages/database` scripts on dotenv 18's own CLI (bin clash), Next agent files disabled. `pnpm dev` smoke-tested (api `/health`, web renders "healthy", Drizzle Studio starts) |
| T1.5b | Replace sonner with react-hot-toast: remove `components/ui/sonner.tsx` + dependency, add `<Toaster>` and `lib/notify.ts` (success/error/undo/promise) | **Done** | `grep -r sonner` empty; undo toast works | D23; toaster in `components/ui/toaster.tsx` (replaces shadcn sonner.tsx): bottom-right, palette tokens, max 3 visible; `lib/notify.ts` (success/error/undo/promise/dismiss); Vitest + jsdom set up for web; 3 tests incl. Undo runs once and the 3-toast limit (verified the test fails without the limiter) |
| T1.6 | Manrope via `next/font`, map `--font-sans`, remove Geist; weight scale utilities | **Done** | All text renders in Manrope; DESIGN §3 scale available | Manrope variable 200-800 self-hosted via next/font/local (@fontsource-variable/manrope 5.3.2, OFL) - Latin preloaded, Latin Extended on demand (rupee); --font-sans; DESIGN §3 scale as utilities (text-display responsive, h1-h3, button, label, body default, meta, lead); Geist removed (unblocked the build) |
| T1.7 | Iconoir: install, `IconoirProvider`, replace lucide in `components/ui/*`, remove `lucide-react` | **Done** | `lucide-react` absent from all package.json + lockfile; UI unchanged visually | iconoir-react 7.12.2; 18 shadcn components swapped; IconoirProvider strokeWidth 1.6, 1.25em; lucide-react removed; spinner is a plain ring; components.json left as lucide (CLI has no Iconoir mapping, typecheck forces the swap) |
| T1.8 | Design tokens: OneDesk palette in `:root`/`.dark` (DESIGN §2) incl. `--chart-*`, sidebar, `--primary-strong`, `--secondary-text`; ThemeProvider default `system`; remove hard-coded `dark` class; theme toggle | **Done** | Light/dark/system work; automated contrast test passes all DESIGN §2.2 pairs | D24, Q16; lib/theme/tokens.ts (data) + globals.css (--od-* raw, shadcn mapping on :root,.dark) incl. chart, sidebar, primary-strong, brand, secondary-text, destructive-foreground, scrim; system default; ThemeToggle on landing + auth pages; contrast.test.ts: 25 pairs per theme + CSS matches tokens + no hard-coded colours; 5 DESIGN values adjusted to pass (D59); cn() fixed for type-scale classes; checked in Chrome: both themes, no hydration warnings |
| T1.9 | Express hardening: helmet, CORS (WEB_URL only, Authorization header), body limits, `trust proxy`, `x-powered-by` off; Scalar/OpenAPI only when `SCALAR_DOCS_ENABLED` (admin-only in prod) | **Done** | Disallowed origin rejected; headers present; `/docs` 404 in prod by default | D20; helmet (CSP default-src 'none'; relaxed CSP only on /docs), CORS = WEB_URL only via origin check, credentials off, 1 MB JSON, trust proxy (TRUST_PROXY), x-powered-by off, request ids, path-only access log, JSON 404/500 without stacks, listen-error message, graceful SIGTERM/SIGINT (verified exit 0); Scalar on in dev, 404 in prod (admin `docsAccess` hook wired in T1.24); 12 tests |
| T1.10 | Rate limiter middleware (per-user/IP, route groups per SECURITY §7) | **Done** | Exceeding limit → 429 + friendly message | per-IP (Express: webhook + IP safety net) and per-user group limiters (tRPC, wired in T1.24); MemoryStore dev/test, Postgres store prod (`rate_limit_hits` UNLOGGED, migrations 0003/0004); friendly 429 + RateLimit headers; 6 store/limiter tests |
| T1.11 | DB base: docker `pgvector/pgvector:pg17`, roles init script, extensions migration (vector, citext, pgcrypto), `set_updated_at()` trigger, enums | **Done** | `db:migrate` on empty DB succeeds; `\dx` shows vector ≥ 0.8 | `pgvector/pgvector:pg17` + healthcheck + init mount; `init/01-roles-and-extensions.sql` (4 roles, vector/citext/pgcrypto); `db:init` for non-docker setups; enums created with their modules (ARCHITECTURE §12.0); verified pgvector 0.8.1 locally |
| T1.12 | Models: `users` (clerk_id, email, plan, role, webhook_token; no password cols), `user_settings`, Corsair tables + indexes, `webhook_events`, `history_log` base | **Done** | Constraints/indexes match ARCHITECTURE §12 | users (no password cols, opaque webhook_token), user_settings, history_log, webhook_events, quotes, 5 corsair_* tables (0.2 schema + our indexes); baseline migration replaces 0000_dusty_morg |
| T1.13 | Pool config + graceful shutdown in `packages/database/index.ts`; separate pools (user/system/corsair) | **Done** | SIGTERM drains and closes pools | user/system pools + lazy corsair pool; max/idle/connect/statement_timeout/application_name from env; idle-error logging; idempotent `closeDatabase()` (signal wiring in api: T1.9) |
| T1.14 | RLS policies + FORCE + `withUserTx` helper (`set_config` tx-local) | **Done** | RLS test passes | D5; ENABLE+FORCE RLS + app_user policies via `app_current_user_id()`; `withUserTx`/`withSystemTx` in services/utils/db-context.ts; 11 database tests (RLS matrix, cross-user write blocked, pooled-session leak, plan/role column guard) + 5 withUserTx tests |
| T1.15 | Scripts: `db:migrate`, `db:check` (check + no-diff), `db:seed` | **Done** | CI fails on schema drift | `db:check` = drizzle-kit check + generate-into-copy (no DB needed; verified it fails on real drift); `db:seed` idempotent (18 public-domain quotes from seed/quotes.json); root scripts via turbo |
| T1.16 | `packages/services/utils`: crypto (AES-256-GCM+AAD+versions), pagination, dates, redact, errors | **Done** | Unit tests incl. rotation | errors (AppError + 10 subclasses with plain-language userMessage), crypto (AES-256-GCM, AAD, keyring + rotation), keyring from env, pagination (opaque cursors), dates (tz, local day, DST-safe, greeting periods), redact re-export; 16 unit tests |
| T1.17 | Logger redaction config | **Done** | Test: tokens/keys/bodies never appear in output | redaction format runs first on every line: sensitive keys at any depth + secret patterns (JWT, Bearer, sk_/sk-/ck_/whsec_/rzp_/AIza, private keys, DB URL passwords), errors/stacks, cycles; 4 tests |
| T1.18 | Clerk setup in Next: provider, middleware protecting `/app(.*)`, env | **Done** | Visiting `/app` signed out → `/sign-in` | @clerk/nextjs 7.12.2: ClerkProvider (our sign-in/up URLs), Next 16 proxy.ts with clerkMiddleware path check for /app (createRouteMatcher is deprecated) + (app) layout server check; web env validates Clerk keys; verified: signed-out /app/* → 307 /sign-in?redirect_url=… (production-format key; dev instances bounce once via Clerk for the dev-browser cookie) |
| T1.19 | Custom **sign-up**: email/password form, password rules + strength meter, show/hide, OTP verify (`input-otp`), Continue with Google | **Done** | New user can sign up both ways; errors plain-language | Custom sign-up on Clerk's signal API (useSignUp): first/last name, email, password with show/hide + strength meter (announced) + rules, email code (input-otp, resend cooldown), Continue with Google (signUp.sso), clerk-captcha slot, plain errors; tests; LIVE CHECK PENDING: run once against your Clerk dev instance (no Clerk keys in the build workspace) |
| T1.20 | Custom **sign-in**: email/password, Continue with Google, SSO callback route, lockout/rate-limit errors, loading/disabled states | **Done** | Wrong password, lockout, unverified email all handled | Custom sign-in (useSignIn): email/password, Google (signIn.sso → /sign-in/sso-callback with HandleSSOCallback), new-device (client trust) and two-step codes (email/phone/TOTP), lockout + rate-limit messages, loading/disabled states, /sign-in/continue for Google users missing a name, /sign-in/tasks for pending session tasks, safe redirect_url; tests; LIVE CHECK PENDING: run once against your Clerk dev instance (no Clerk keys in the build workspace) |
| T1.21 | Forgot/reset password flow (code + new password) | **Done** | Reset works end-to-end | /sign-in/reset-password: email → code → new password (strength meter, sign out other devices on by default) → finalize; tests; LIVE CHECK PENDING: run once against your Clerk dev instance (no Clerk keys in the build workspace) |
| T1.22 | `auth` module: `me`, `sessions`, `revokeSession`; sign-out | **Done** | Session list shows devices; revoke works | Backend done: auth.me, auth.sessions, auth.revokeSession (refuses current session; other users' sessions look missing; history session_revoked). Sign-out button + sessions UI with T1.29/settings; 2026-12-09: Settings → 'Where you're signed in' (components/auth/signed-in-devices.tsx, hooks/api/auth.ts): devices from auth.sessions (this device first, place, last active), Sign out per device and 'Sign out all other devices' after a confirm dialog, this device signs out via Clerk, plain-words errors incl. rate limit; tests |
| T1.23 | JWT verification in `context.ts` (verifyToken + iss/azp/aud), ctx `{userId, clerkId, sessionId}`, lazy upsert | **Done** | JWT test suite (SECURITY §12) passes | Context carries only the bearer token; protectedProcedure verifies lazily (shape, RS256, Clerk session-token category, signature, exp/nbf, azp, iss, sub, sid) then resolves users.id as app_system (D45, D49, D50); Clerk's thrown errors mapped to 401; 17 JWT tests |
| T1.24 | `protectedProcedure` + rate-limited procedure; all routes except health protected | **Done** | Test asserts no stray `publicProcedure` | protectedProcedure (default per-user limit), rateLimitedProcedure(...groups), adminProcedure; unauth matrix over every non-health procedure × 4 bad tokens; tests: no publicProcedure outside health, no user/tenant id in any input schema; admin-only prod docs (D51) |
| T1.25 | Client token handling: Bearer in `create-client.ts`; retry once on 401 with fresh token; then sign-in redirect | **Done** | Expired token transparently refreshed | Bearer header on every tRPC call (Clerk getToken); authRetryLink retries once with getToken({skipCache:true}) on UNAUTHORIZED, second 401 → signOut + /sign-in?redirect_url=current path; server components use auth().getToken(); tests with the real HTTP link |
| T1.26 | Clerk webhooks (`user.created/updated/deleted`) with Svix + idempotency | **Done** | Signature tests pass; user row synced | POST /webhooks/clerk (express.raw before json, 1 MB) → WebhooksService: Svix verify, idempotency row, failed events re-claimed on retry; user.created/updated/deleted + session.created (login history); tests: bad/edited/stale/missing signatures, replay, ignored types, failure→retry, exact-bytes over HTTP |
| T1.27 | Account deletion (DB cascade + Corsair rows + Clerk delete) | **Done** | Cascade test passes; no orphan rows | UserService.deleteAccount: one app_system tx deletes Corsair permissions/events/entities/accounts then users (rest cascades), Clerk delete after commit (failure logged, data stays gone); user.deleteAccount needs the exact words; tests: cascade, other user untouched, Clerk failure, idempotent webhook delete. UI lands with settings |
| T1.28 | Routing shell: Next route groups `(landing)`, `(auth)`, `(app)/app/[[...slug]]`; TanStack Router (basepath `/app`, CLI generation, auth `beforeLoad`, typed routes, loaders, `preload="intent"`) | **Done** | Deep links to every `/app/*` route load directly; no route conflicts | D7; (landing)/(auth)/(app) groups; app/[[...slug]] → app-entry (ssr:false) → router/app-root; TanStack Router 1.171 basepath /app, tsr CLI (tsr.config.json, watcher in pnpm dev), root beforeLoad guard, typed params/search (zod), settings loader (auth.me), preload intent, not-found/error/pending states, 13 routes with phase placeholders, hooks/api/health.ts; 19 router tests |
| T1.28b | Dashboard shell at `/app` (index route): greeting card with time-zone greeting + daily quote, widget placeholders wired to `dashboard.summary` (empty states until Gmail/Calendar connect); `users.last_seen_at` touch | **Done** | Greeting changes with local time; quote changes daily; no hard-coded values | D26, Q17; services/dashboard (summary: greeting period from user_settings.timezone, first name, deterministic daily quote, AI actions 7 d, lastSeenAt, gmail/calendar parts not connected until P3/P4) + dashboard.summary route; user.syncTimeZone (browser zone, D64); web: greeting card (orange frame, live date/time in zone, quote, last updated), KPI row, Missed/Incoming/Upcoming with Connect empty states and Join ≤10 min, skeleton, usePresence (last_seen_at), tests; 2026-12-08 redesign per reference B (your request): palette v2 (greys/orange/violet, both themes, 35 contrast pairs), KPI cards with dot sparklines + change vs last week, Your activity dot-matrix chart (history_log per local day by you/assistant, Week/Month), sortable Incoming mail table, Meetings/Missed side cards; friendly 'couldn't reach the server' error with a dev hint |
| T1.29 | App layout: shadcn sidebar (collapsible, mobile sheet), top bar, compose button, account menu, skip link | **Done** | Keyboard + mobile usable | built with the reference-B redesign: components/app (app-layout, app-sidebar, user-menu, nav, brand-mark); shadcn Sidebar collapsible to icons + rail, mobile sheet; skip link to #main; sticky top bar (Search, Write); Google account card, Connected apps group, user card (plan, theme, Settings, Log out via Clerk); aria-current + tooltips; tests |
| T1.30 | React Query defaults per ARCHITECTURE §6 (remove `staleTime: Infinity`) | **Done** | Defaults documented in code | lib/query-client.ts: 30 s / 10 min, refetchOnWindowFocus, retry 1 and never on 4xx, mutations never retry; QUERY_TIMES per ARCHITECTURE §6; staleTime Infinity removed; tests |
| T1.31 | Tests: JWT, isolation harness (router matrix scaffold), RLS, cascade, encryption, webhook signature | **Done** | All green in CI | Done so far: JWT suite, router unauth matrix + guards, RLS, cascade, encryption, webhook signature, rate limits. Left: web tests for auth pages and the bearer client; 2026-12-09: added auth hand-off tests (Google callback, finishing a Google sign-up, Clerk session tasks; redirect_url kept and never off-site), signed-in devices, formatAgo; harness renders the Toaster. Totals: web 222, services 82, trpc 40, api 22, database 11, logger 6 |
| T1.32 | CI: typecheck, lint, test (Postgres service), db:check, build, RULES/CLAUDE mirror check, bundle-secret check | **In progress** | Pipeline green | 2026-12-09: .github/workflows/ci.yml (Node 26, pnpm from packageManager, pgvector/pg17 service): RULES/CLAUDE mirror, format:check, check-types, lint, db:check, test, build with placeholder Clerk values, bundle scan for secret values (canary key, sk_/whsec_/PEM shapes). Every step run locally and green; repo formatted once with Prettier (style commit). Done once the first GitHub run is green |

## Phase 2 — Integrations + Corsair (Gmail & Calendar first)

| ID | Task | Status | AC | Notes |
|---|---|---|---|---|
| T2.1 | `clients/corsair.ts`: `createCorsair({ multiTenancy, database: corsairPool, kek, hub, permissions })`, Gmail + Calendar plugins | **Done** | `corsair.withTenant(userId)` works; versions pinned | corsair 0.2.63 facts in MEMORY; Q20–Q22 settle `encryptDataAtRest`, `tunnel`, `oauthMode`; 2026-12-11: packages/services/clients/corsair.ts (only importer of corsair/@corsair-dev/*), corsair 0.2.69 + gmail 0.1.16 + googlecalendar 0.1.11 pinned (D76); multiTenancy, app_corsair pool, encryptDataAtRest, permissions strict + async 15m deny, hub tunnel off, workflows off, redirectURL = web return page (D75); narrow CorsairGateway; optional env (all three or none); real-client test against the test DB |
| T2.2 | Mount Hub delivery at `/api/corsair` (after `express.json()`); block public management subpaths | **Done** | Dashboard dot green; `GET /api/corsair/tenants` → 404 | D6; 2026-12-11: apps/api/src/corsair.ts at /api/corsair before /api: POST on the base path only, express.raw (Corsair checks the Hub HMAC over exact bytes, D77), every other path 404 (management routes have no auth), 503 without keys; tests incl. real Corsair refusing a forged delivery |
| T2.3 | `integrations` module: model (`connected_accounts`), service (createConnectLink with allowlisted `returnTo`, status, disconnect via `manage.disconnect`, reconnect), route, hooks | **Done** | Status reflects Corsair `connectionStatus`; disallowed `returnTo` rejected | Q18 (`GET /integrations/return`); 2026-12-11: connected_accounts (+ provider, integration_status enums, RLS, app_user no DELETE), IntegrationsService (overview with reconcile against Corsair, createConnectLink with allowlisted returnTo + https-only connect URL, finishConnect, disconnect), integrations.* routes (sensitive limit on connect/disconnect), dashboard reads real status. Return via the web page /app/integrations/return (D75, replaces the Q18 API route) |
| T2.4 | Integrations tab UI: app cards, step-by-step guide per app (plain language), progress state, status chips, connect/disconnect/reconnect, Undo-free confirm on disconnect | **Done** | Non-technical walkthrough test passes | 2026-12-11: /app/integrations: Ready to connect (Gmail, Calendar) + Coming soon (7 apps), status chips with words + icons, 3-step guide in a sheet (what OneDesk will do / allow at Google / come back), Disconnect with confirm + link to Google's connections page, return page, sidebar shows the Gmail address and connected apps; tests + Chrome check (light, dark, phone). Live connect waits for your Corsair keys |
| T2.5 | Corsair error mapping: `AuthMissingError`/`ReconnectRequiredError` → `needs_reconnect` + banners | **Done** | Revoking access in Google shows "Reconnect Gmail" | 2026-12-11: lost access → needs_reconnect (Corsair can't tell never-connected from lost; our row remembers, D78), banner across the app with Reconnect that returns to the same page, card message; translateCorsairError maps AuthMissing/ReconnectRequired for the Gmail/Calendar services. Live Google revoke check waits for your keys |
| T2.6 | Backfill jobs on connect (Gmail 90 d / 2k msgs; Calendar −30/+180 d) | **Done** | Inbox populated after connect without blocking UI | Q6; Moved to Phase 3/4 (D79): needs the emails / calendar_events tables and the job runner, which arrive with the Gmail and Calendar modules; 2026-12-14: Gmail part done: connecting Gmail queues a `gmail-import` job (pg-boss in the API, one per person); it copies the last 90 days / 2,000 messages, and the inbox says 'Bringing in your mail…' meanwhile. Calendar part comes with Phase 4; 2026-12-24: Calendar part done: connecting Google Calendar queues `calendar-import` (one per person), which copies 30 days back and 180 ahead; the calendar says 'Bringing in your calendar…' meanwhile |
| T2.7 | History entries: integration_connected / disconnected | **Done** | Appear in history | 2026-12-11: history integration_connected (once, on the transition) / integration_disconnected (only if it was connected), in the same transaction |
| T2.8 | Onboarding checklist component | **Done** | Reflects real progress | 2026-12-11: 'Get set up' card on the home page from real progress (account, Gmail, Calendar), links to Connect apps, hidden when done or dismissed (user_settings.onboarding.checklistDismissed via user.dismissChecklist, every device). KPI cards say 'Shows up once your mail syncs' instead of fake zeros |

## Phase 3 — Gmail

| ID | Task | Status | AC | Notes |
|---|---|---|---|---|
| T3.1 | Models `emails`, `email_priority` + indexes; projection from Corsair entities/API responses | **Done** | Upsert idempotent on (user_id, external_id) | 2026-12-14: models/gmail.ts (emails with generated search_tsv, email_priority), migrations 0007 (generated) + 0008 (triggers, grants, FORCE RLS); upsert on (user_id, external_id); parse.ts turns Gmail messages into rows (plain text only, HTML converted, drafts skipped); RLS tests |
| T3.2 | Service: list (cursor), getThread, send, reply, replyAll, forward, drafts CRUD, archive/unarchive, trash/restore, labels list/create/apply/remove, read/unread, star | **Done** | Each mutates Gmail via Corsair + projection + history in one tx | 2026-12-14: 3A done: list (cursor, views, one row per conversation), thread, labels, sync, archive/unarchive, trash/restore, read/unread, star, add/remove label (Gmail first, then row + history in one tx). 3B: send, reply, reply all, forward, drafts, label create; 2026-12-21: 3B: composeContext (reply / reply all / forward prefilled, threaded with In-Reply-To + References), saveDraft / drafts / openDraft / discardDraft, send / cancelSend / sendStatus, createLabel. Drafts live in Gmail (no copy in OneDesk); sent messages are saved to `emails` so Sent shows them at once |
| T3.3 | Undo-send window via `scheduled_actions` | **Done** | Undo within window prevents send | Phase 3B; 2026-12-21: Send saves the Gmail draft, writes a `scheduled_actions` row (run_at = now + user_settings.undo_send_seconds, default 10 s) and queues a delayed `gmail-send` job; Undo flips pending → cancelled and the draft comes back in the editor; the job claims pending → running atomically, so Undo and the send can't both win (D84). Payload holds ids only, never content |
| T3.4 | Inbox UI: virtualised list, priority tabs, rows, hover quick actions, skeletons, empty states | **Done** | 5k rows scroll smoothly | 2026-12-14: /app/inbox: virtualised list (@tanstack/react-virtual, only visible rows in the page), tabs All/Unread/Urgent/Important/Starred + folder menu (Inbox, Sent, Archive, Trash), hover/focus quick actions, keyboard (j/k, e, #, s, Shift+U/I), skeleton, empty / not connected / importing states; checked in Chrome (light, dark, phone) |
| T3.5 | Thread view + sticky actions; prefetch on hover/focus | **Done** | Opening a hovered thread is instant | 2026-12-14: /app/inbox/$threadId: messages oldest → newest with the newest open, sticky actions, labels menu, attachments listed, saved-copy notice when Gmail is unreachable; prefetch on hover/focus; opening marks read quietly (no history) |
| T3.6 | Compose (drawer/panel), preview & send, recipients chips, attachments | **Done** | Preview before send always; attachment arrives intact | `messages.send` takes `raw` MIME → build MIME in `utils/mime.ts` (verified); Phase 3B; 2026-12-21: /app/compose (new, ?draft=, ?mode=&message=) and replies/forwards under the conversation; To/Cc/Bcc chips, autosave to Gmail drafts 2 s after typing, attachments up to 10 MB in all via POST /uploads/attachments (D85), preview of the whole message before Send, Undo toast, Discard behind a confirm; utils/mime.ts builds the message (UTF-8, encoded words, RFC 2231 file names, refuses header line breaks); /app/drafts lists drafts; checked in Chrome (light, dark, phone) |
| T3.7 | Optimistic updates + Undo toasts for archive/label/trash/read/star | **Done** | Rollback on failure | 2026-12-14: one useMailAction hook: changes every cached list and the open thread at once, rolls back with a plain message if Gmail refuses, Undo toast runs the opposite action |
| T3.8 | Basic search box → routes to `/app/search` | **Done** | | full search in Phase 8; 2026-12-14: search box above the list → /app/search?q= (full search Phase 8) |
| T3.9 | Tests: send email + history tx, isolation for gmail router | **Done** | Green | 2026-12-14: isolation for the gmail router (another person never sees or changes your mail) and service tests done; send + history test comes with 3B; 2026-12-21: compose service tests (reply/forward forms, drafts, undo window, failed sends, attachments, isolation: another person can't undo, check or use your send or uploads), MIME tests incl. header injection, router end-to-end send + undo + history, upload route over HTTP, delayed job, web compose tests |

## Phase 4 — Calendar

| ID | Task | Status | AC | Notes |
|---|---|---|---|---|
| T4.1 | Model `calendar_events` + projection | **Done** | CHECK end ≥ start | 2026-12-24: models/calendar.ts (`calendar_events`: primary calendar, recurring events as single occurrences, all-day events stored 00:00 UTC to the exclusive end date, guests jsonb, my answer, Meet + Google links https-only), migrations 0011 (generated) + 0012 (trigger, grants, FORCE RLS); calendar/parse.ts (cancelled and working-location events skipped, HTML descriptions to text); RLS tests |
| T4.2 | Service: range list, create/update/delete, attendees + `sendUpdates`, Meet link via `conferenceData` | **Done** | Meet link appears in event + invite email received | Phase 4A (2026-12-24): reading done: `calendar.range` (OneDesk's copy, ≤ 43 days), `calendar.event` (guests, notes), `calendar.sync` (reloads that range from Google: new, changed and removed events; once a minute per range), `calendar.preferences` / `setView`. Create/update/delete, guests + `sendUpdates` and Meet links come in 4B. Note: in googlecalendar 0.1.11 `events.create` passes no query parameters (no `sendUpdates`, no `conferenceDataVersion`); only `events.update` does, so 4B creates, then updates with the Meet request and invites (to verify live); Phase 4B (2026-12-24): `calendar.createEvent` / `updateEvent` / `deleteEvent` (per-person "send" limit). Create = `events.create`, then `events.update` with the guests (`sendUpdates: all`) and the Meet request (`conferenceDataVersion: 1`) because Corsair's create drops query parameters; if that second step fails the new event is deleted again. Edit reads the whole event first and changes only the form's fields (reminders, colour, rooms, guests' answers kept; Google's formatted description kept when unchanged); only the organiser may edit; a recurring event's occurrence changes alone. Delete tells guests when you organise it; as a guest it only leaves your calendar; already gone counts as done. `events.delete` allowed for people by override, denied to the assistant (D89). Live check: TRACKER "Calendar live writes" |
| T4.3 | 7-day view (default) with current-time line, all-day row | **Done** | Default view = week | 2026-12-24: /app/calendar: 7-day grid (default) from the person's first day of the week, all-day row, hours with overlapping events side by side, a line at the current time, opens at 07:00 (or the week's first event); phones get the same days as a list; chips solid (going), dashed (not confirmed), struck through (declined), in words for screen readers; event details popover (time, place, Join Google Meet, your answer, guests, notes, Open in Google Calendar); checked in Chrome (light, dark, phone) |
| T4.4 | Month view + toggle; persisted in `user_settings` | **Done** | Preference survives reload | 2026-12-24: Week / Month toggle (and keys w / m), saved in `user_settings.default_calendar_view` through `calendar.setView`, so it opens the same on every device; month = six weeks, three events a day + '+N more', a day's number opens its week; Today, Previous / Next (← / →, t); `?view=&date=` deep links, bad values ignored |
| T4.5 | Quick-create popover + full event sheet; invite flow; "Add Google Meet link" switch | **Done** | ≤ 4 clicks to create with Meet + invite | 2026-12-24: click an empty slot (week) or day (month) → quick-create popover: title, day, start – end, guests (chips), "Add Google Meet video call" (turns on with the first guest unless you chose), More options; New event button or n → the full sheet (all day, starts / ends rows, guests, Meet, place, notes; bottom sheet on phones). Save says "Save and invite" / "Save and update guests" and shows "Google will email …" when guests are on it. Create with Meet + invite: click slot, type title, type guest, Save = 4 steps. Checked in Chrome (light, dark, phone) |
| T4.6 | Prefetch adjacent ranges; optimistic create/move | **Done** | 2026-12-24: create, edit (including moving to another time) and delete change every cached range at once and are put back if Google refuses; the form keeps what you typed and shows the reason. Dragging an event to move it is not built (moving is done in the editor): see "Drag to move events" |
| T4.7 | History + undo for event create/update/delete | **Done** | | 2026-12-24: every create / change / delete writes `history_log` (event_created / event_updated / event_deleted, undoable) in the same transaction as our copy; the toast's Undo deletes a new event, puts the old details back, or creates a deleted one again (guests are invited again). The History page's own Undo comes with T7.1 |
| T4.8 | Tests: isolation, create with Meet | **Done** | | 2026-12-24 (4A): isolation done (services: ranges, single events, reloads and the dashboard never cross people; router end-to-end; RLS); 2026-12-24 (4B): create with guests + Meet (fake Google that keeps Corsair's create behaviour), the two-step rollback, full-update preservation, organiser-only edits, delete notifications, isolation for writes (services, router, RLS), people-vs-assistant delete permission against the real Corsair client |

## Phase 5 — AI

| ID | Task | Status | AC | Notes |
|---|---|---|---|---|
| T5.1 | `clients/openai.ts`, `clients/gemini.ts`, common `LlmClient`; model allowlist; verify current cheap model IDs/deprecations | Todo | Heavy models rejected | D10 |
| T5.2 | Priority classifier job + `email_priority`; badges + filters in inbox; user override | Todo | New mail classified < 10 s after arrival | Q13 |
| T5.3 | "Your AI key" page per reference UI: tabs OpenAI / Google Gemini / Anthropic (Claude), Check key, Save, Remove, provider help from `ai.providers`; encrypted, last4 only; Pro gating for Gemini/Claude | Todo | Free user cannot add Gemini/Claude; key never returned; Save disabled until Check passes | D25, Q15 |
| T5.3b | Key resolution + usage metering: own key → Pro app key (daily caps) → friendly "add key / upgrade" state | Todo | Free user without key never hits app key; caps enforced | D21 |
| T5.4 | Agent tool layer (per Q4 decision) over `corsair.withTenant(userId)` | Todo | Tenant cannot be chosen by model | Q4; implementation per Q19 (core `buildCorsairTools`) |
| T5.5 | Agent loop + sessions/messages; Corsair `require_approval` → preview cards → approve/deny → `executePermission` | Todo | The example prompt (invite + email) produces 2 previews and executes on approve | |
| T5.6 | Follow-up limiter (default 2, CHECK ≤ 3) + confirmation dialog after Approve | Todo | Test: model forced to act after 2 questions; nothing sends without dialog confirm | D18 |
| T5.7 | `/app/ai` UI: chat, preview cards (edit/cancel), streaming text | Todo | | |
| T5.8 | In-chat History panel (recent sessions + AI actions, reopen, "View full history") | Todo | Reads `history` module | |
| T5.9 | Prompt-injection hardening (data wrapping, recipient highlighting) | Todo | Red-team test emails don't trigger unconfirmed actions | |
| T5.10 | AI rate limits + per-user daily caps | Todo | | |

## Phase 6 — Remaining integrations (one module each)

| ID | Task | Status | AC | Notes |
|---|---|---|---|---|
| T6.1 | `drive`: list recent, search, open; agent tools | Todo | | |
| T6.2 | `sheets`: list, read range, append row (confirm); agent tools | Todo | | |
| T6.3 | `docs`: verify plugin; list/search, read text, create from markdown; agent tools | Todo | | Fallback in table above |
| T6.4 | `meet`: verify plugin; create space, recent conference records; agent tools | Todo | | Fallback in table above |
| T6.5 | `slack`: channels, recent messages, post (confirm); agent tools | Todo | | |
| T6.6 | `github`: my issues/PRs, create issue (confirm); agent tools | Todo | | |
| T6.7 | `jira`: my issues, create/transition (confirm); agent tools | Todo | | |
| T6.8 | Integration guides + cards for all six; isolation tests per router | Todo | | |

## Phase 7 — History, feature requests, settings, shortcuts

| ID | Task | Status | AC | Notes |
|---|---|---|---|---|
| T7.1 | `history` module: list (filters type/date, cursor), detail, stats, undo | Todo | Undo works for supported actions | |
| T7.2 | `/app/history` UI + EvilCharts activity graph (per day/type, palette chart tokens + patterns) | Todo | Chart accessible (text alt) | |
| T7.3 | `feature-requests`: create (optimistic + toast), list by votes, upvote/unvote (tx with count), status chips; admin status change | Todo | Double-vote impossible (unique) | |
| T7.4 | Feature requests survive account deletion anonymised (`user_id` SET NULL, shown as "Former user"); votes cascade + count recomputed | Todo | Test passes | D19 |
| T7.5 | `settings` module + page (appearance, calendar, email undo-send, assistant & keys, shortcuts, account) | Todo | | Time zone: a manual choice must stop the browser auto-sync (D64). |
| T7.5b | Billing module: `plan_limits`, `ai_usage`, `subscriptions`, `payments`; Razorpay Subscriptions create/cancel; Checkout UI; `/webhooks/razorpay` with HMAC + idempotency; billing page | Todo | Test-mode purchase flips plan only via webhook; signature tests pass | D22, Q14 |
| T7.5c | Dashboard widgets live: Missed / Incoming mail / Upcoming meetings + stats; `⌘J` Overview palette with server-side search | Todo | All widgets from API; palette opens anywhere | D26 |
| T7.6 | Shortcut registry, `?` overlay (kbd), command palette (command), per DESIGN §9 | Todo | All listed shortcuts work; disabled in inputs | |

## Phase 8 — Realtime, advanced search, vector search

| ID | Task | Status | AC | Notes |
|---|---|---|---|---|
| T8.1 | Gmail Pub/Sub setup doc + `gmailSubscribe`; Calendar push; watch renewal job | Todo | New email appears < 5 s | GCP needed |
| T8.2 | `webhooks` module: opaque token routing, idempotency, `processWebhook`, after-hooks → projections | Todo | Duplicate events skipped | |
| T8.3 | Browser realtime (per Q7) → query invalidation | Todo | No polling in client | Q7 |
| T8.4 | Reconciliation on app open / reconnect (per Q5) | Todo | | Q5 |
| T8.5 | ngrok setup + README section | Todo | New dev can test webhooks in 10 min | |
| T8.6 | `search`: friendly filters UI (From, date range, attachment, label, unread) → Gmail `q` compiler (tested) | Todo | Users never type operators | |
| T8.7 | Embeddings job (emails + events), HNSW index, `iterative_scan` | Todo | | |
| T8.8 | Hybrid search (FTS + vector + remote), RRF merge, < 1 s p95 on 50k emails benchmark | Todo | Benchmark recorded in MEMORY | |

## Phase 9 — Public pages, polish, QA, security review

| ID | Task | Status | AC | Notes |
|---|---|---|---|---|
| T9.1 | Home: navbar (How it works, Sign in, Get started, theme toggle), animated hero/demo loop, scroll sections with screenshots, CTA | Todo | Lighthouse perf ≥ 90 | |
| T9.2 | How it works: animated 5-step flow, animated data-flow diagram, 3 EvilCharts ("Illustrative demo data"), real screenshots | Todo | Reduced-motion variant works | |
| T9.3 | Capture real UI screenshots (light + dark) | Todo | | |
| T9.4 | Accessibility pass (axe on every route, keyboard walkthrough, contrast) | Todo | 0 serious/critical axe issues | |
| T9.5 | Responsive pass (360 px → desktop) | Todo | | |
| T9.6 | Performance pass (NFR table in PRD) | Todo | Targets met or documented | |
| T9.7 | Full test pass + E2E (Playwright) for critical flows | Todo | | |
| T9.8 | Security review against SECURITY.md checklist, incl. mobile-readiness checks (SECURITY §13, ARCHITECTURE §17) | Todo | Every box ticked or tracked | |
| T9.9 | Docs final update (README, ARCHITECTURE, MEMORY) | Todo | | |

## Blocked / to verify

| Item | Reason | Proposed fallback |
|---|---|---|
| Binary assets | `apps/web/app/favicon.ico` was not in the shared dump | Copy from the original repo (docs/SETUP.md step 3, optional). Fonts resolved: Manrope is committed (T1.6) |
| Google Docs plugin | Not in Corsair public catalog (package 0.1.7 verified, corsair 0.2 compatible) | Drive-based read + custom Corsair plugin for writes |
| Google Meet plugin | Not in Corsair public catalog (package 0.1.3 verified) | Meet links via Calendar `conferenceData` |
| Corsair connect return URL | Project-wide only | Done (D75): the Hub returns to the web page `/app/integrations/return`, which asks the API (signed in) for the stored, allowlisted `returnTo` |
| Corsair upgrade | Pinned 0.2.69 (D76); 0.2.9x adds `disconnect({ revoke: true })` | Re-check and upgrade once a release is a few days old; then revoke Google's grant on disconnect |
| Production Google OAuth mode | `managed` (Corsair's app) vs `byo` (our app + Google verification) | Decide before launch (Q22); start verification early if `byo` |
| Gmail OAuth verification | Restricted scopes need Google review for production | Use test users in dev; start verification early |
| Gmail live import | Built and tested against a fake Gmail; not yet run against a real mailbox | First run with your Corsair keys: connect Gmail, watch the inbox fill, archive and Undo once |
| Gmail live send | Compose, drafts and the undo window are tested against a fake Gmail that reads back our real MIME; not yet sent through real Gmail | With your keys: send yourself a reply with an attachment (try Undo once), then check it arrives threaded and the file opens |
| Attachment size through Corsair | Corsair sends Gmail the whole message in a JSON request; reports suggest that route refuses much less than Gmail's 35 MB (413 at ~11 MB). OneDesk caps attachments at 10 MB per email (D85) | Send a ~9 MB attachment once with real keys; raise or lower the cap from what happens |
| Calendar live writes | Create / edit / delete are tested against a fake Google Calendar that behaves like Corsair 0.2.69 (create ignores query parameters) | With your keys: create an event with a guest and Meet; check the guest gets Google's invitation and the Meet link opens; edit it, then delete it (the guest gets the cancellation) |
| Drag to move events | Not built in Phase 4 (events move by editing their times) | Add drag on the week grid if people ask for it |
| Calendar live import | Built and tested against a fake Google Calendar; not yet run against a real calendar | With your keys: connect Google Calendar, open Calendar, check this week matches Google (recurring meetings, all-day events, declined ones struck through) |
| New mail without opening the inbox | The Gmail plugin has no history API; OneDesk syncs when the inbox opens or the window regains focus (at most once a minute) | Push updates via Gmail watch + Corsair webhooks with realtime (Phase 8) |