# MEMORY (persistent agent memory)

> Read at the start of every task. Update after every meaningful change. Newest entries first within each section.

## Current context
- **Date:** 2026-12-24. **Phase:** 4 done (Calendar: import, week and month views, details, create / edit / delete with guests, invites and Meet, undo; T4.1–T4.8 and the Calendar part of T2.6). Phase 3 done (Gmail). Live checks wait for your Clerk and Corsair keys (SETUP §7b). T1.32 waits for its first green GitHub run. **Next:** Phase 5 (AI).
- Product: **OneDesk — a single desk for all your work tools.**
- Git: one branch, `main`; small Conventional Commits; no feature branches (your decision).
- Starter: rebuilt from the full repo dump into git; binary assets (`favicon.ico`, Geist `.woff`) were not in the dump and must be copied from the original (Geist is replaced by Manrope in T1.6).
- Reference UI received: **A** "Your AI key" page, **B** dashboard layout (DESIGN §5.1). Home (landing) page: no reference yet.
- Setup from scratch: `docs/SETUP.md`.

## Decisions (and why)
| # | Decision | Why | Status |
|---|---|---|---|
| D42 | Roles + extensions via `packages/database/init/*.sql` (docker initdb / `db:init`); migrations as `app_migrator` in three parts (custom helpers, generated baseline, custom security) | Extensions and BYPASSRLS roles need a superuser; custom SQL kept out of generated files | **Done** |
| D43 | `app_current_user_id()` SQL helper (empty setting → NULL) used by every RLS policy | Pooled sessions keep `''` after a tx-local `set_config` | **Done** |
| D44 | `app_user` gets column-level `UPDATE (last_seen_at)` on `users` only | A bug can't let a user change plan/role/email | **Done** |
| D45 | Tenant resolution (verified Clerk id → users.id) runs as `app_system` | Must read `users` before a tenant is known | **Done** (UserService.resolveFromClerk, 60 s per-process cache) |
| D46 | Each package's tests use their own DB `onedesk_test_<package>`, rebuilt per run (init SQL + migrations) | turbo runs packages in parallel | **Done** |
| D47 | Rate limits in two layers: Express per-IP (webhooks; IP safety net) + tRPC per-user groups; MemoryStore dev/test, Postgres store prod | Per-user limits need the verified user id, which only tRPC has | **Done** |
| D48 | `createApp(options)` in apps/api/src/server.ts (env, limits, `docsAccess`) | Testable on an ephemeral port; production docs closed unless an admin check is supplied | **Done** |
| D49 | tRPC context carries only the raw bearer token; `protectedProcedure` verifies it lazily once per request (`ctx.getAuth()`) | Health never pays for auth; one code path for Express, OpenAPI and (later) SSE connectionParams | **Done** |
| D50 | Only Clerk **session** tokens are accepted (JOSE `cat` = `cl_B7d4PD111AAA`), `azp` must be the web origin | `verifyToken` also accepts JWT-template tokens signed by the same instance | **Done** |
| D51 | Production API docs: admin session via `Authorization: Bearer` or `?access_token=`; anything else 404; the OpenAPI document is embedded in the page when guarded | The docs page can't add a header to its own `/openapi.json` fetch; the access log records paths only | **Done** |
| D53 | Manrope self-hosted with `next/font/local` from `@fontsource-variable/manrope` (files committed), not `next/font/google` | Builds and CI never depend on fonts.googleapis.com; same output (next/font self-hosts either way); Latin Extended covers ₹ | **Done** |
| D54 | Clerk custom flows on the **signal API** (`useSignIn`/`useSignUp` → `{ signIn, errors, fetchStatus }`, `finalize({ navigate })`, `HandleSSOCallback`) | Current API in @clerk/nextjs 7; the old hooks live under `legacy` | **Done** |
| D55 | `/app` protection = `proxy.ts` path check (`auth.protect()`) + `(app)` layout server check; no `createRouteMatcher` | Clerk deprecates route matchers in favour of checks near the resource; the API stays the real boundary | **Done** |
| D56 | Auth routes as optional catch-alls: `/sign-in`, `/sign-in/{reset-password,sso-callback,continue,tasks}`, `/sign-up`; unknown sub-paths 404 | ARCHITECTURE §3; one entry per Clerk flow step | **Done** |
| D57 | `redirect_url` is untrusted: only same-origin, non-auth paths (`lib/auth/redirect.ts`), default `/app` | No open redirects after sign-in | **Done** |
| D58 | Palette as data (`lib/theme/tokens.ts`) + raw `--od-*` CSS tokens mapped to shadcn vars on `:root, .dark`; a test resolves globals.css and checks 25 pairs per theme | DESIGN §2 asks for tokens as data (mobile mirror); the test keeps CSS, data and WCAG in step | **Done** |
| D59 | T1.8 contrast fixes beyond DESIGN §2.2: light muted `#746559`, dark secondary-text `#B87454`, inputs `#97887B`/`#78675B`, `--destructive-foreground` `#FFF9F1`/`#601410`, `--scrim` | Pairs the components draw that DESIGN hadn't measured failed WCAG (muted on fills 4.16, brown on dark cards 4.07, white on light-red 1.71, input borders 1.3) | **Done** |
| D60 | Route guard reads `auth.isSignedIn` from router context (Clerk `useAuth` after `isLoaded`); `router.invalidate()` when it changes; signed out → `redirect({ href: absolute /sign-in?redirect_url=/app… })` (full page load) | Clerk isn't loaded during the first render; an absolute href makes TanStack leave the SPA for Next's page | **Done** |
| D61 | `trailingSlash: 'never'`; the dashboard link is still built as `/app/` (TanStack joins basepath + `/`), Next 308s `/app/` → `/app` on reload | Accepted: client navigation never hits Next; only reloads redirect once | **Done** |
| D62 | `pnpm dev` (web) = `tsr generate && concurrently "tsr watch" "next dev"`; `routeTree.gen.ts` committed | Router plugin has no Turbopack support (D7); concurrently works the same on Windows and Unix; committed tree keeps typecheck working without a generate step | **Done** |
| D63 | React Query defaults in `lib/query-client.ts` (30 s / 10 min, focus refetch, 1 retry, never on 4xx, mutations never) + `QUERY_TIMES` per data type | ARCHITECTURE §6; one place to tune caching | **Done** |
| D64 | Time zone: the browser reports `Intl…timeZone` once per page load (`user.syncTimeZone`); the server stores it only if it differs; a manual choice in Settings (T7.5) must switch this off | `user_settings.timezone` defaults to UTC, so greetings were wrong until something set it; no migration needed now | **Done** |
| D65 | The web app takes API types from `RouterOutputs` (`lib/dashboard-types.ts`), never from `@repo/services` | Keeps the web app independent of server code; types still come from one source | **Done** |
| D66 | Night greeting copy is "Working late, {name}?" | "Good night" reads as a goodbye | **Done** |
| D67 | Palette v2: neutral greys + white cards, brand orange `#F26B1D` (accessible `#C2410C` for text/buttons), violet highlight, green/red only for change lines; replaces the poster palette | Your request (2026-12-08) to match reference B's colours in both modes | **Done** |
| D68 | Dashboard layout follows reference B closely (sidebar with account card, Connected apps group, user card + Settings/Log out; KPI cards with dot sparklines; big dot-matrix chart; sortable table); no brand, names or data copied | Your request (2026-12-08): "change the dashboard as per the reference" | **Done** |
| D69 | The big chart shows **your activity** (history_log per local day, you vs assistant), not mail volume | It's the only real data before Gmail connects (Phase 3); mail volume can be added as a series later | **Done** |
| D70 | Dot charts are our own small components (SVG sparkline, HTML dot matrix), not EvilCharts | A dot matrix isn't an EvilCharts chart; HTML dots stay round at any width | **Done** |
| D72 | Prettier covers code only (`ts, tsx, js, mjs, cjs, css`); Markdown is not formatted. Repo formatted once (style commit); CI runs `pnpm format:check` | Prettier pads Markdown tables (huge doc diffs, breaks row-prefix edits of TRACKER) | **Done** |
| D73 | CI bundle check scans `apps/web/.next/static` for secret **values** (a canary `CLERK_SECRET_KEY`, `sk_live/test_…`, `whsec_…`, PEM private keys), not variable names | The env schema and Clerk legitimately mention `CLERK_SECRET_KEY` by name in client code; only a value would be a leak | **Done** |
| D75 | Corsair's Hub returns everyone to the **web page** `/app/integrations/return` (its `hub.redirectURL`); the page calls `integrations.finishConnect` (signed in), which returns the stored, allowlisted `returnTo` once. Replaces Q18's API route | A browser trip to our API carries no token, so an API route can't tell whose connect finished; the Hub's redirect has no tenant | **Done** |
| D76 | Corsair pinned to **0.2.69** (+ gmail 0.1.16, googlecalendar 0.1.11), not the newest: pnpm's release-age guard refused same-day releases and Corsair ships several a day. Its postinstall (downloads frpc) is **disallowed** (`allowBuilds: corsair: false`) | Supply-chain safety; we run with `tunnel: false` | **Done** |
| D77 | `/api/corsair` uses `express.raw` and sets `req.rawBody`; replaces the old "express.json first" note | Corsair ≥ 0.2.6x verifies the Hub's HMAC over the exact bytes and warns that re-serialised JSON fails | **Done** |
| D78 | Status rules: Corsair `connected` → connected; otherwise a row that was connected → `needs_reconnect`; a connect older than 60 min → back to `not_connected` (or `needs_reconnect` if it had worked); disconnect keeps the row as `disconnected` | Corsair reports `missing_credentials` both for "never connected" and "access lost"; only our row knows which | **Done** |
| D79 | T2.6 (backfill on connect) moves to Phase 3 (Gmail) and Phase 4 (Calendar) | It writes to `emails` / `calendar_events` and needs the job runner; both arrive there | **Done** (Gmail) |
| D80 | Corsair plugins run in **cautious** mode (writes allowed, destructive calls need approval). The AI agent (Phase 5) must wrap every tool call in `runAsAgent()` = Corsair `runWithMode("strict")`; Corsair keeps the stricter of the two | In strict mode Corsair refused the user's own clicks (archive, star) as unapproved writes. The agent still gets approval-for-every-write | **Done** |
| D81 | Background jobs: **pg-boss 12.41.0** inside `apps/api` (schema `pgboss`, `app_system` role, `stately` queues, one waiting job per person via `singletonKey`). Services queue work through a small `JobQueue` interface (`utils/jobs.ts`), so they don't depend on pg-boss and tests record jobs instead. `JOBS_ENABLED=false` turns the worker off | The plan's choice (ARCHITECTURE §8); no Redis needed | **Done** |
| D82 | Disconnecting Gmail deletes OneDesk's copies of that mail (`emails`, and with them `email_priority`) in the same transaction. Gmail itself is untouched; reconnecting imports again | Keeping copies of mail from an account you disconnected would surprise you and is data we no longer need | **Done** |
| D83 | The Gmail plugin gets one Corsair override, `drafts.delete: allow` (destructive, so cautious mode would hold it for approval), for the Discard button. Under `runAsAgent` Corsair combines the override with strict's policy and keeps the stricter (`deny`), so the assistant still can't delete drafts. Checked in Corsair's code (`za`/`zn`) and by a test against the real client | Discard must work for people; the assistant's limits must not loosen | **Done** |
| D84 | Send = save the Gmail draft, then a `scheduled_actions` row (run_at = now + undo_send_seconds) and a delayed `gmail-send` pg-boss job that sends that draft (`drafts.send`). Undo flips the row pending → cancelled and reopens the draft; the job claims pending → running atomically. The row holds ids only; the message stays in Gmail. Sending is refused when no worker runs jobs (`JobQueue.runsJobs`) | One source of truth for Undo, nothing to recover on restart, no message content stored by OneDesk | **Done** |
| D86 | Calendar sync = reload the range being looked at: show OneDesk's copy at once, then read that range from Google (a day wider each side), save new and changed events (by etag) and delete ours that Google no longer has in it; at most once a minute per range. The first import covers 30 days back, 180 ahead | googlecalendar 0.1.11 has no sync token; reloading a range is always right for recurring series and deletions, and costs one or two calls per view | **Done** |
| D87 | All-day events are stored 00:00 UTC on the first day to 00:00 UTC on the day after the last, and shown by date; ranges are widened 14 h for them. Timed events are instants shown in the browser's zone | An all-day event is a date, not a time; it must sit on the same day for everyone | **Done** |
| D88 | On phones the calendar shows the week (or the month's busy days) as a day-by-day list instead of a 7-column grid | A 7-column grid is unreadable at 390 px | **Done** |
| D89 | The Calendar plugin gets one Corsair override, `events.delete: allow` (destructive), so people can delete events; under `runAsAgent` the assistant is still denied (tested against the real client) | Same reasoning as D83 | **Done** |
| D90 | Writing events: create with `events.create`, then `events.update` adding guests (`sendUpdates: all`) and the Meet request (`conferenceDataVersion: 1`), deleting the event again if that fails. Edits read the event (`events.get`) and send it back whole with only the form's fields changed. Only the organiser edits; a recurring event's occurrence changes alone. Undo is the opposite action from the toast | Corsair 0.2.69's create drops query parameters and the plugin has no patch; a full update must not lose reminders, rooms or answers | **Done** |
| D91 | Input errors from our own zod refinements reach people in our words: the tRPC error formatter uses the first custom issue's message ("The event must end after it starts."), else the generic one | Server-side checks should read as well as the form's | **Done** |
| D85 | Attachments upload to `POST /uploads/attachments` (Express, raw bytes, bearer token, 10 MB) into `mail_uploads` (bytea, owner-only RLS, deleted after sending or a day). The server rebuilds the whole message from uploads on every draft save; forwarding or reopening a draft copies Gmail's files into uploads first. Cap: 10 MB per email, to verify with real keys (Corsair sends the message as JSON, which Gmail limits more tightly than its 35 MB upload) | Keeps the 1 MB JSON limit everywhere else; a draft can be rebuilt any time | **Done** |
| D74 | "Where you're signed in" ships now on /app/settings (rest of Settings stays Phase 7); "Sign out all other devices" revokes one by one from the client, stopping at the first failure | Finishes T1.22 without a new endpoint; the sensitive limit (10/min) covers normal use and the error says to wait | **Done** |
| D71 | Route errors say "We couldn't reach the OneDesk server" for network failures; in development they also name `NEXT_PUBLIC_API_URL` and link to the API's /health | Your "Failed to fetch" report: the cause is almost always setup (API not running, wrong URL, `WEB_URL`/CORS) | **Done** |
| D52 | Shared test helpers in `@repo/services/testing` (throwaway RSA key, Svix secret, AES key; signed tokens/webhooks) and import-free `@repo/services/test-env` for vitest configs | No test reaches Clerk or Svix; every package tests auth the same way | **Done** |
| D41 | Disable Next's auto-generated `apps/web/AGENTS.md` (`agentRules: false`, `experimental.agentUpgrade: false`) | One source of agent rules (RULES/CLAUDE); avoids tool-written instructions in the repo | **Done** (reversible) |
| D36–D40 | Corsair 0.2 follow-ups: Q18 connect return via `GET /integrations/return`; Q19 core `buildCorsairTools` instead of `@corsair-dev/mcp`; Q20 `encryptDataAtRest: true`; Q21 `hub.tunnel: false` + one ngrok tunnel; Q22 `oauthMode: 'managed'` in dev, production choice before launch | Found while re-verifying `corsair@0.2.63` source (Gotchas) | **Decided** (2026-12-07, "use the defaults") |
| D35 | Cross-platform readiness rules (ARCHITECTURE §17, RULES §6a) | A mobile app comes later and must reuse backend + shared logic | **Decided** (brief 2026-12-07) |
| D34 | pnpm 12 supply-chain settings in `pnpm-workspace.yaml`: `allowBuilds` (esbuild, @swc/core), tRPC bundled agent skills declined (`permissions: … skills: false`), `minimumReleaseAgeExclude` written by pnpm for fresh releases we pinned | pnpm 12 fails install on unapproved build scripts and holds back very new releases | **Done** |
| D33 | TS 6 tsconfig: `node.json` uses `moduleResolution: "bundler"` + `module: "CommonJS"`, `types: ["node"]`, no declaration emit; api uses bundler resolution; web drops `baseUrl` | TS 6 deprecates node10 resolution and `baseUrl`, no longer auto-loads `@types/*`; declaration emit caused TS2883 on source-only packages | **Done** |
| D32 | Work directly on `main`, no feature branches | Your instruction (2026-12-07) | **Decided** |
| D31 | Daily quotes: seeded curated public-domain set (authors died before 1929), admin-editable; no AI quotes (Q17) | Your default | **Decided** |
| D30 | Pro ₹499/month, no annual; Pro daily caps 200 chats / 2,000 classifications / 5,000 embeddings in `plan_limits` (Q14) | Your default | **Decided** |
| D29 | Distinct red for destructive actions only (`#B3261E` / `#F2B8B5`) (Q16) | "Delete" must not look like the orange "Send" | **Decided** |
| D28 | `@trpc/react-query` → `@trpc/tanstack-react-query` (`createTRPCContext`) | TanStack Router loaders need `queryOptions` | **Done** (T1.5) |
| D27 | Newest *compatible* versions: TS 6.0.3 (not 7.0.2), ESLint 9.39.5 (not 10.16.0), zod-openapi 5.4.6 (not 6.0.3), react-day-picker 9.14.0 (not 10) | Peer limits: typescript-eslint 8.74.0 `<6.1.0`, eslint-plugin-react 7.37.5 `≤^9.7`, trpc-to-openapi 3.5.0 needs zod-openapi `^5.4.4`; shadcn calendar is v9 code | **Done** (T1.5) |
| D26 | Dashboard at `/app`: time-zone greeting, daily quote from `quotes` table, missed/incoming/upcoming, `⌘J` overview; layout per reference B | Your instruction; no hard-coded data | **Decided** |
| D25 | Anthropic (Claude) BYOK, Pro-only like Gemini; own key may use an allowlist incl. larger models, app key stays cheap (Q15) | Reference UI + your default | **Decided** |
| D24 | Palette: burnt orange / smoke brown / steel blue (replaces monochrome brief); light-mode text orange `#B94B18`, dark-mode brown text `#B36B4A` for AA | Your palette + measured contrast | **Decided** |
| D23 | Notifications: react-hot-toast (replace sonner) | Your instruction | **Decided** |
| D22 | Pro via Razorpay Subscriptions; plan changes only from signed webhooks; prices/limits in `plan_limits` | Your answer | **Decided** |
| D21 | App OpenAI key only for Pro; free users need BYO key for AI | Your answer | **Decided** |
| D20 | Scalar docs off in production by default; if enabled, admin-only | Hides attack-surface map | **Decided** |
| D19 | Feature requests survive account deletion, anonymised (`user_id` SET NULL); votes cascade | Your answer ("keep") | **Decided** |
| D18 | Follow-ups: default 2, hard cap 3; preview + confirmation dialog before any send | Your answer | **Decided** |
| D17 | Reconciliation sync on app open (>15 min away) and on reconnect | Webhooks not guaranteed; no timers | **Decided** |
| D16 | Only EvilCharts `recharts-*` items, not `echarts-*` | Stack mandates Recharts; avoids a second chart engine | **Decided** |
| D15 | Bearer tokens (no cookies) to API → CORS `credentials: false` | Consistency; no CSRF surface; mobile-ready | **Decided** |
| D14 | Opaque `users.webhook_token` in webhook URLs | Corsair docs: don't expose internal tenant IDs | **Decided** |
| D13 | Job runner pg-boss 12 | Postgres-only, inside apps/api | **Decided** |
| D12 | Realtime via tRPC subscriptions over SSE + Postgres LISTEN/NOTIFY | Stays in tRPC pattern; multi-instance safe; no polling | **Decided** |
| D11 | Embeddings 1536-dim; `model` column per vector; Gemini uses `outputDimensionality: 1536` | One index, but never mix models in a query | **Decided** |
| D10 | AI model IDs in env (`AI_MODEL_DEFAULT=gpt-4o-mini`) + allowlist | gpt-4o-mini snapshot reportedly scheduled for shutdown ~Jan 2027 (secondary source, not yet checked on OpenAI's page) | Decided; re-verify Phase 5 |
| D9 | zod 4 | Starter on zod 4.3.5 → 4.6.7 | **Done** |
| D8 | Recharts 2.15.4 → 3.x and migrate shadcn `chart.tsx` | EvilCharts registry is built on Recharts 3 | **Done** (3.11.3) |
| D7 | TanStack routes generated with `@tanstack/router-cli`, not the bundler plugin | Router plugin has no Turbopack support (Next 16 default) | **Decided** |
| D6 | Corsair management routes not exposed publicly; use `corsair.manage.*` in-process | Management handler has no auth (still true in 0.2: options are only basePath/body limits/error hook) | **Decided** |
| D5 | Postgres RLS with transaction-local `app.current_user_id` + FORCE RLS + separate DB roles | Defence in depth | **Decided** |
| D4 | Agent write confirmations use Corsair permissions (`require_approval` → preview → `executePermission`) | Native, frozen args, single-use, tenant-scoped | **Decided** |
| D3 | Never expose Corsair MCP `run_script`; allowlisted typed tools over `corsair.withTenant(userId)` (Option A) | `run_script` = `new Function(code)` in our process | **Decided** |
| D2 | Two cache layers: Corsair `corsair_entities` → projection into typed `emails` / `calendar_events` | FKs, composite indexes, RLS, joins | **Decided** |
| D1 | Corsair tenant ID = our `users.id` (uuid text), not Clerk ID | Clerk ID changes can't orphan data | **Decided** |

## Conventions
- Module = DB model + service (`model.ts`, `index.ts`) + optional client + tRPC route + web hook + components + route. See RULES §1.
- History logging happens **inside the same transaction** as the action (`HistoryService.log(tx, …)`).
- Not-owned → `NOT_FOUND`.
- Priority levels: urgent / important / normal / low. Shown without colour (DESIGN §2).
- Times are `timestamptz`, displayed in `user_settings.timezone`.
- shadcn `components/ui/*` files have no semicolons; keep their style when editing, and don't run Prettier over untouched files.

## Gotchas and API quirks
- **TanStack Router merges validated search over the raw address.** `match.search = { ...raw, ...validateSearch(raw) }`, so a key the validator drops keeps its raw, unchecked value. Validators must return every key they own (undefined when invalid). Found via `/app/compose?draft=../etc`; the inbox's `?view=` had the same hole (the server still refused it).
- **A Corsair call blocked by permissions resolves quietly** (a denied response, no throw). Our void-returning gateway methods would hide it; the assistant (Phase 5) must read Corsair's result, not just await the call.
- **Corsair returns at most 700 KB of a downloaded file inline**; larger files go to a host "file sink" (`corsair/http` setFileSink). `clients/corsair.ts` installs one that keeps the bytes in memory for a minute (`fileBytes`).
- **A bare `corsair_integrations` row (no key) stops the real Corsair client** with "No DEK found for integration": Corsair only sets an integration up when the row is missing. Tests that insert such rows clean up after themselves (`afterAll` truncate), and `clients/corsair.test.ts` starts from empty tables; otherwise the result depends on file order (cold cache vs warm).
- **googlecalendar 0.1.11:** `events.create` sends no query parameters (so `sendUpdates` and `conferenceDataVersion` are dropped); `events.update` passes them. `events.getMany` has no `syncToken`, and there is no endpoint that lists calendars (primary only). `getMany` with `singleEvents: true` expands recurring events; page with `pageToken`.
- **Corsair's endpoint schemas don't check calls:** they describe tools for the assistant; bodies pass through as given, so `conferenceData` reaches Google although the plugin's event schema leaves it out.
- **Google Calendar PUT replaces the whole event**, and with `conferenceDataVersion: 1` a body without `conferenceData` removes the Meet link; leave the version out to keep the conference as it is.
- **`<li aria-label>` gives no reliable name** to assistive technology (and Testing Library won't find it by name): name a day by a heading or a button inside it.
- **ICU formats date ranges with different spaces** around the dash on different machines ("21–27 Dec" vs "21 – 27 Dec"); compare with spaces normalised. The web tests have no jest-dom: use `toBeTruthy()` and `getAttribute()`.
- **Gmail drafts:** `drafts.update` replaces the whole message (so every save rebuilds it, attachments included) and gives the draft a new message id; a draft that was sent or deleted elsewhere answers 404, and saving then starts a new draft. `drafts.send` on a sent draft is a 404 too, so a retried send can't go twice.
- **Drafts may have no recipients**: `buildMime(..., requireRecipients: false)` for saves; `send` checks recipients itself.
- **Empty values in `.env` mean "not set".** `.env.example` lists optional settings as `KEY=`; the env parsers in database, services, logger and api drop empty values before checking (the web app does the same with `emptyStringAsUndefined`). Before 2026-12-17 an `.env` copied from `.env.example` failed every test with "Invalid environment variables".
- **Two copies of `@trpc/client` can exist** (pnpm makes one per peer set; adding pg-boss brought `@opentelemetry/api` into `next`'s peers for apps/web only). An error from one copy fails `instanceof TRPCClientError` from the other, so 429s looked like unknown errors. Check errors with `isClientError()` (`lib/query-client.ts`, by name), never `instanceof`.
- **The Gmail plugin has no history API.** Sync lists `after:<last sync − 1 h> -in:drafts` and re-checks the newest 200 INBOX/UNREAD ids to catch archive/read changes made elsewhere. Without `-in:drafts` Gmail lists drafts and every sync re-fetches them.
- **Corsair `strict` mode blocks the user's own writes** (D80): plugins are `cautious`; the agent wraps calls in `runAsAgent`.
- **Virtual lists render no rows in jsdom** (the scroller is 0 px tall): the inbox tests give the `conversation-scroller` element a `clientHeight`.
- **The test Gmail (`fake-corsair.ts`) is per owner**: `createFakeMailbox({ owner })` shows an empty mailbox to every other tenant, like the real thing; without `owner` every tenant shares it.
- **Flex children need `min-w-0` to shrink**: the app's `<main>` (SidebarInset) didn't have it, so one long line in a conversation widened the whole page past the screen.
- **react-hot-toast keeps toasts in a global store**: `renderApp` renders a `<Toaster />` and calls `toast.remove()` first, so a toast from one test can't satisfy another.
- **GitHub Actions + pnpm 12**: `pnpm/action-setup@v6` (version from `packageManager`) before `actions/setup-node@v6` with `cache: pnpm`. pnpm also offers `pnpm/setup@v1` as the successor; switch when convenient.
- **Next's dev overlay shows errors the page already handled.** A failed loader (e.g. API down → `TRPCClientError: Failed to fetch`) appears in the overlay pointing at `__root.tsx` even though the friendly error page rendered. Check the API (`http://localhost:8000/health`), the `@repo/api` lines in the `pnpm dev` terminal, and DevTools → Network (CORS) before debugging React.
- **`sr-only` on a `<table>` doesn't hide its width**: tables ignore `width: 1px`, so a hidden table widened the phone layout. Put `sr-only` on a wrapping `<div>`.
- **Postgres GROUP BY with a bound parameter**: `to_char(created_at AT TIME ZONE $1, …)` in SELECT and GROUP BY are different parameters to Postgres ("must appear in the GROUP BY clause"). Group by position: `.groupBy(sql`1`, sql`2`)`.
- **shadcn `Empty` has `md:p-12`**: passing `p-4` doesn't override it at md and up; pass `md:p-6` too.
- **next-themes 0.4.6 (latest, unmaintained since 2025-03) logs "Encountered a script tag while rendering React component"** in development with React 19.2+. Harmless (the theme script runs from the server HTML; production is silent). Revisit if a fixed release appears or replace with a small in-house provider.
- **Web test harness:** `router/test-api.ts` (fake tRPC, no app imports) + `router/testing.tsx` (`renderApp(path)`). Mock with `vi.mock("~/trpc/client", async () => (await import("~/router/test-api")).trpcClientMock)`; importing the app from a mock factory causes a circular import.
- **TanStack Router + basepath:** `location.href` in `beforeLoad` excludes the basepath (prefix `/app` yourself); `publicHref` has it but is marked private. The router must only run client-side (`next/dynamic` with `ssr: false` inside a `"use client"` file).
- **Route files are created/renamed by `tsr`**: it rewrites `createFileRoute("…")` paths to match the file. Run `pnpm dev` (watcher) or `pnpm --filter web routes` after adding a route file, then commit `router/routeTree.gen.ts`.
- **tailwind-merge doesn't know our type-scale utilities**: it read `text-button` as a colour and dropped `text-primary-foreground` from buttons (wrong label colour). `lib/utils.ts` registers `display, h1–h3, button, label, body, meta, lead` as font sizes; add new `--text-*` sizes there too.
- **No hard-coded colours in TSX is enforced** by `lib/theme/contrast.test.ts` (Tailwind palette classes and hex values). After `shadcn add`, replace `text-white`/`bg-black/50` with tokens (`text-destructive-foreground`, `bg-scrim`).
- **Clerk reads its sign-in/up URLs from `process.env` itself**, not from our `env.js` defaults: pass `signInUrl`/`signUpUrl` to `clerkMiddleware(handler, { … })` and `<ClerkProvider>` explicitly or signed-out redirects go to Clerk's hosted Account Portal.
- **Clerk dev instances bounce a browser through Clerk's domain once** (`x-clerk-auth-reason: dev-browser-missing`) to set the dev-browser cookie; production keys go straight to `/sign-in`. Not a bug in our proxy.
- **`NEXT_PUBLIC_*` values are inlined at build time:** changing the Clerk publishable key needs a rebuild (and `rm -rf .next` if Turbopack reuses a cache).
- **`notFound()` under a `<Suspense>` placed in a layout returns HTTP 200** (streaming already started). Put Suspense inside the page, after the `notFound()` check.
- **react-hook-form `watch()` trips React Compiler** (`react-hooks/incompatible-library`): use `useWatch({ control, name })`.
- **Radix `Slot` (shadcn `FormControl`) lets child props win:** passing `aria-describedby` to the input drops the form-message link. Put extra descriptions in their own live region instead.
- **jsdom lacks `ResizeObserver` and `document.elementFromPoint`** (input-otp uses both): inert stand-ins in `apps/web/vitest.setup.ts`.
- **Check for a stale `next-server` before smoke tests:** an old `next start` on the same port makes every check hit the previous build (`EADDRINUSE` only shows in its log).
- **Clerk `verifyToken` (exported from `@clerk/backend` 3.x) THROWS** the first verification error (`withLegacyReturn`); only the internal one returns `{ data, errors }`. `verifyClerkSessionToken` wraps it in try/catch: an uncaught throw would have turned bad tokens into 500s. Found by the JWT test suite.
- **Clerk 3.x requires `azp` once `authorizedParties` is set** (a token without `azp` is rejected with `token-invalid-authorized-parties`). Fine for the web. **Phase 9 (mobile):** native Expo tokens may carry no `azp`/origin; decide then (separate verification path for the mobile client), do not drop `authorizedParties` for the web.
- **Clerk session tokens carry JOSE header `cat: "cl_B7d4PD111AAA"`** (JWT templates: `cl_B7d4PD222AAA`); test tokens must include it.
- **Vitest configs load imported workspace files with Node's resolver**: anything a config imports (`@repo/database/test-urls`, `@repo/services/test-env`) must have no extensionless relative imports. Test setup files (`setupFiles`) go through Vite and may import freely.
- **tRPC `createCaller` errors are raw `TRPCError`s**: the `errorFormatter` (plain-language messages, no stack) only shapes the wire response. Test client-facing messages through `fetchRequestHandler`, not the caller.
- **`vi.mock` is hoisted above imports**: mock `@repo/services/clients/clerk` (or `../clients/clerk`) with a partial `importOriginal` and import the services normally; the mock applies to services' relative imports too (same resolved file).
- **Services and trpc packages have no ESLint config yet** (only web + api lint). T1.32 adds lint for every package.
- **Corsair 0.2.63 (verified from package types, 2026-12-07):**
  - `createCorsair(config)`: `database` accepts `pg` Pool | postgres.js `Sql` | Kysely | better-sqlite3 (corsair depends on kysely + kysely-postgres-js). Extra options: `dbTables` (rename `corsair_*` tables), `multiAccount` (keep off), `encryptDataAtRest` (Q20), `manual` (self-hosted connect), `errorHandlers`.
  - `approval` → renamed `permissions` (deprecated name). Global: `{ timeout: '15m', onTimeout: 'deny', mode: 'asynchronous' }`. Plugin modes `open | cautious | strict | readonly`; policies `allow | deny | require_approval`; risk levels `read | write | destructive`.
  - `withTenant(id, { accounts?, connectLinks? })`: `connectLinks` defaults to true, so a call to an unconnected app mints a connect link and spends the Hub's hourly allowance. **Jobs must pass `connectLinks: false`.**
  - `manage`: `tenants.list/create/get`, `plugins.list/get`, `connectionStatus.get({ tenantId })`, `permissions.get`, `connect.createLink({ plugin, tenantId, oauthMode?: 'byo'|'managed', providerName? })` → `{ connectUrl, expiresAt?, tenantId }`, `connect.resolve`, `connect.oauthCallback`, **`disconnect({ plugin, tenantId, account? })`** (new).
  - **No per-link return URL**: `hub.redirectURL` is project-wide (Q18).
  - `hub`: `projectApiKey`, `signingSecret`, `apiUrl`, `instanceKey` (multi-instance hosts), `oauthCallbackUrl`, `redirectURL`, `tunnel` (`ck_dev_` keys auto-tunnel via frpc; `false` or `CORSAIR_TUNNEL=0` to opt out; Q21), `allowWorkflowExecution` (**keep off**: evaluates Hub-delivered code in-process).
  - Exports still present: `processWebhook(corsair, headers, body, { tenantId })`, `executePermission(corsair, token)`, `managementHandler` / `toExpressHandler` (no auth). New core helpers: `buildCorsairTools(corsair, { plugin?, operations?, tenantId? })` → `{ name, operation, description, schema, execute }[]`, `listOperations`, `getSchema`, `getInputSchema` (Q19).
  - `@corsair-dev/mcp` 0.1.147 depends on corsair 0.2.63, express 4, `@modelcontextprotocol/sdk`, `@ai-sdk/mcp`, LangChain/Mastra/LlamaIndex adapters, and ships a `corsair-mcp` bin. Tool helper: `buildCorsairToolDefs(options)`.
  - All nine plugins accept corsair 0.2 (googledocs needs ≥ 0.2.13) and zod ^4.1.13.
- **Corsair (unchanged):** `multiTenancy: true` makes `withTenant()` mandatory (type-level). Five tables; `tenant_id` is TEXT with **no FK** to users → delete explicitly on account deletion.
- **Corsair Express mount (0.2.69, replaces the 0.2.63 note):** Hub delivery needs the **raw** body (`express.raw` + `req.rawBody`); a JSON parser in front makes the signature check fail ("Invalid tunnel signature"). Mounted before the `/api` OpenAPI middleware, which shares the prefix.
- **Corsair says `missing_credentials` for a person who never connected**, not `not_connected` (that means the plugin isn't set up at all). Don't treat it as "lost access" without our row (D78).
- **Corsair development delivery URL:** with a `ck_dev_` key Corsair sends the Hub `CORSAIR_DELIVERY_URL`, else `http://localhost:${PORT||3000}/api/corsair` (the web port, and unreachable anyway). Set it to the ngrok URL (SETUP §7b).
- **Corsair gmail plugin:** `usersGetProfile` isn't in the nested API tree in 0.1.16; the connected address comes from the account key `gmail.keys.get_email_address()`. Calendar stores no address.
- **pnpm `minimumReleaseAge`:** `pnpm add` of a same-day release adds it to `minimumReleaseAgeExclude` and fails on its build script. Revert the workspace file and pick an older version (D76).
- **Corsair Hub keys:** `ck_dev_…` locally, `ck_prod_…` in prod; prod delivery URL registered in the Hub dashboard.
- **Corsair webhooks are not guaranteed** (docs). Out-of-order updates are backfilled by Corsair automatically.
- **Gmail realtime:** `@corsair-dev/gmail` `gmailSubscribe` arms `users.watch` on *our* Google Cloud Pub/Sub topic; Hub verifies the Pub/Sub push JWT. Watch expires ~7 days → renewal job.
- **Gmail send:** `messages.send` input is `raw` (base64url RFC 2822 MIME) → we build MIME ourselves (`utils/mime.ts`).
- **Gmail search:** `messages.list` input accepts `q` → friendly filters compile to it.
- **Calendar:** `events.update` accepts `conferenceData.createRequest` + `conferenceDataVersion` (Meet) and `sendUpdates` (invites); `events.create` drops both (D90). googlecalendar 0.1.11 has no "list calendars" endpoint: primary calendar only.
- **Clerk `verifyToken`:** options `jwtKey | secretKey`, `authorizedParties` (azp), `audience`, `clockSkewInMs`. **No issuer option** → check `iss` ourselves. `@clerk/nextjs` 7.12.2 peers: next `^16.1.0-0`, react `~19.3.0-0` (OK with 19.3.1).
- **EvilCharts registry:** `https://evilcharts.com/r/registry.json`; items like `recharts-bar-chart`; source imports `@/registry/ui/...` → confirm shadcn rewrites to `~/…` on install.
- **TanStack Router + Next 16:** use router CLI generation (D7).
- **pgvector:** need ≥ 0.8 for `hnsw.iterative_scan`. Image `pgvector/pgvector:pg17`.
- **TypeScript 6:** `moduleResolution: node`/`node10` and `baseUrl` are deprecated (error TS5107/TS5101); `@types/*` are no longer auto-included (set `types`); `declaration: true` on source-only packages triggers TS2883 "inferred type cannot be named" for drizzle/tRPC exports.
- **pnpm 12:** install fails with `ERR_PNPM_IGNORED_BUILDS` until build scripts are approved (`pnpm approve-builds <pkg>` writes `allowBuilds`). `pnpm approve '!<pkg>'` declines a package's extra requests (used for tRPC's bundled agent skills). Very new releases are held back unless listed in `minimumReleaseAgeExclude` (pnpm writes the entries when you pin them).
- **Node 25+ no longer ships Corepack:** install pnpm with `npm i -g pnpm@12.26.0` (or a version manager), not `corepack enable`.
- **eslint-plugin-react-hooks 7** adds React Compiler rules (`set-state-in-effect`, `purity`, …). Prefer real fixes (e.g. `useSyncExternalStore` for media queries); scoped disable only with a reason.
- **Recharts 3:** `Tooltip` props no longer include `payload`/`label` (read from context) → custom tooltip content types its props from `DefaultTooltipContentProps`; legend content takes `LegendPayload[]`; `dataKey` may be a function (don't use it directly as a React key).
- **react-resizable-panels 4:** `PanelGroup` → `Group` (`direction` → `orientation`), `PanelResizeHandle` → `Separator`. The Group sets its own flex direction; a Separator inside a vertical Group has `aria-orientation="horizontal"`.
- **tRPC 11 React:** `createTRPCContext<ServerRouter>()` → `{ TRPCProvider, useTRPC, useTRPCClient }`; create the client with `createTRPCClient` (the `createTRPCProxyClient` alias is deprecated).
- **Next build prerenders `/`** and the starter page calls the API during the build → set `NEXT_PUBLIC_API_URL` to a running API or the build fails. Goes away when `/` becomes the landing page (T1.28 / T9.1).
- **tsup (T1.1):** the api bundle includes `@repo/*` **and all third-party deps** (`noExternal: [/^@repo\//, /.*/]`, `external: ['pg-native']`). With pnpm's isolated `node_modules`, a dep of `@repo/logger` (winston) or `@repo/database` (pg) is not resolvable from `apps/api/dist`, so leaving them external breaks `node dist/index.js`. Add any native/optional module that fails to bundle to `external` and to apps/api dependencies.
- **dotenv 18 ships its own `dotenv` bin** (`dotenv run [-q] -- <cmd>`), which shadows dotenv-cli's `dotenv` in any package that depends on both. `packages/database` (depends on `dotenv` for `dotenv/config`) now uses `dotenv run -q -- drizzle-kit …` and no longer has `dotenv-cli`; root, api, services, trpc and web keep dotenv-cli (`dotenv -- …`). Missing `.env` is not an error for either.
- **Next 16.5 writes `AGENTS.md` into the app on `next dev`** (agent rules + "upgrade reminders"). Disabled in `apps/web/next.config.js` with `agentRules: false` and `experimental.agentUpgrade: false`; our agent rules live only in RULES.md / CLAUDE.md.
- **Vitest/Vite sets `process.env.BASE_URL = "/"`** (Vite's base path), which collides with the api's `BASE_URL`. Test configs set `BASE_URL` explicitly. CommonJS packages name their config `vitest.config.mts`.
- **Env parsers** (`parseApiEnv`, `parseLoggerEnv`, `parseServicesEnv`, …) take `Record<string, string | undefined>` (not `NodeJS.ProcessEnv`, whose `NODE_ENV` is narrowed by some type packages) and throw `Invalid environment variables for <package>` + `z.prettifyError` output.
- **Postgres for tests/dev without Docker:** `TEST_DATABASE_ADMIN_URL` (default `postgres://postgres:postgres@localhost:5432/postgres`) must be a superuser. `packages/database/test-urls.ts` is side-effect free so vitest configs can import it; `testing.ts` pulls in the init script.
- **drizzle-kit `--out` is resolved as `./<value>`**: pass relative paths. Its CLI is `bin.cjs` next to the main entry (exports only `.` and `./api`).
- **drizzle imports:** tables from `@repo/database/schema`; `db`, `systemDb`, `sql`, operators and `Tx` from `@repo/database`.
- **express `cors` with a string `origin`** sends that origin to every caller; use a function so non-allowed origins get no CORS headers.
- **Express request augmentation:** `declare global { namespace Express { interface Request { … } } }` (the `express-serve-static-core` module isn't resolvable under pnpm).
- **Env files per package:** each app/package loads its own `.env` (api via dotenv-cli, web via Next, database via dotenv). Until T1.3 fixes `setup.sh`, copy the root `.env` into `apps/api`, `apps/web` and `packages/database` (docs/SETUP.md).

## Dependency matrix (npm, checked 2026-12-07; installed unless marked "later")

| Package | Starter | Now | Note |
|---|---|---|---|
| node / pnpm | >=18 / 9.0.0 | 26.14.0 LTS / 12.26.0 | `engines.node >=26.0.0`; `packageManager pnpm@12.26.0` |
| typescript | 5.9.2–5.9.3 | **6.0.3** (exact) | 7.0.2 blocked: typescript-eslint 8.74.0 peer `>=4.8.4 <6.1.0` |
| next / react / react-dom | 16.1.0 / 19.2.0 | 16.5.1 / 19.3.1 / 19.3.1 (exact) | |
| @types/react / @types/react-dom / @types/node | 19.2.2 / 19.2.2 / 22.15.3 | 19.3.3 / 19.3.0 / 26.6.11 | @types/node added to every TS package |
| eslint / @eslint/js | 9.39.1 | **9.39.5** | 10.16.0 blocked: eslint-plugin-react 7.37.5 peer `≤^9.7`; @eslint/js 10 needs eslint 10 |
| typescript-eslint / @next/eslint-plugin-next / eslint-plugin-react-hooks | 8.50 / 15.5 / 5.2 | 8.74.0 / 16.5.1 / 7.1.1 | react-hooks 7 = React Compiler rules |
| eslint-config-prettier / eslint-plugin-only-warn / eslint-plugin-turbo / globals | 10.1.1 / 1.1.0 / 2.7.1 / 16.5.0 | 10.1.9 / 1.2.1 / 2.11.14 / 17.15.0 | |
| turbo / prettier | 2.7.2 / 3.7.4 | 2.11.14 / 3.10.2 | |
| tailwindcss + @tailwindcss/postcss / postcss | 4.1.18 / 8.5.6 | 4.3.5 / 8.5.34 | |
| @tanstack/react-query | 5.90.16 | 5.108.6 | |
| @trpc/server, client, tanstack-react-query | 11.8.1 | 11.36.7 (exact) | `@trpc/react-query` removed |
| trpc-to-openapi / zod-openapi | 3.1.0 / (peer only) | 3.5.0 / **5.4.6** | zod-openapi 6.0.3 blocked (peer `^5.4.4`); now an explicit dep |
| zod | 4.3.5 | 4.6.7 | |
| drizzle-orm / drizzle-kit / pg / @types/pg | 0.45.1 / 0.31.8 / 8.16.3 / 8.16.0 | 0.45.4 / 0.31.11 (exact) / 8.23.1 / 8.23.1 | |
| dotenv / dotenv-cli | 17.2.3 / 11.0.0 | 18.0.10 / 11.1.0 | dotenv 18 bin shadows dotenv-cli → `packages/database` uses `dotenv run -q --` and dropped dotenv-cli |
| express / cors / @scalar/express-api-reference | 5.2.1 / 2.8.5 / 0.8.30 | 5.3.0 / 2.8.6 / 0.10.47 | `apiReference({ url })` unchanged |
| tsup / tsx / @swc/core | 8.5.1 / 4.21.0 / 1.15.8 | 9.0.0 / 4.23.15 / 1.16.30 | tsup 9 builds with the existing config |
| winston | 3.19.0 | 3.19.0 | |
| recharts (+ react-is) | 2.15.4 | 3.11.3 (+ 19.3.1) | `chart.tsx` migrated |
| react-hook-form / @hookform/resolvers | 7.70.0 / 5.2.2 | 7.93.0 / 7.0.12 | resolvers 7 keeps `@hookform/resolvers/zod`; needs RHF ≥ 7.55 |
| react-day-picker | 9.13.0 | **9.14.0** | 10.0.2 held: shadcn `calendar.tsx` is v9 code |
| react-resizable-panels | 4.2.1 | 4.27.1 | `resizable.tsx` migrated |
| @radix-ui/* | various | latest (e.g. dialog 1.3.3, select 2.4.3) | see `apps/web/package.json` |
| @t3-oss/env-nextjs, date-fns, input-otp, cmdk, vaul, embla-carousel-react, next-themes | 0.13.10, 4.1.0, 1.4.2, 1.1.1, 1.1.2, 8.6.0, 0.4.6 | 0.13.11, 4.4.0, 1.5.0, 1.1.1, 1.1.2, 8.6.0, 0.4.6 | |
| class-variance-authority, clsx, tailwind-merge, tw-animate-css | 0.7.1, 2.1.1, 3.4.0, 1.4.0 | 0.7.1, 2.1.1, 3.7.3, 1.4.0 | |
| lucide-react / sonner | 0.562.0 / 2.0.7 | removed (T1.7 / T1.5b) | |
| @clerk/nextjs / @clerk/backend / svix | — | 7.12.2 / 3.36.2 / 2.11.2 | web / services |
| iconoir-react / server-only | — | 7.12.2 / 0.0.1 | web |
| Manrope | — | @fontsource-variable/manrope 5.3.2 (files copied into `apps/web/app/fonts`, package not installed) | OFL-1.1 |
| helmet / express-rate-limit | — | 8.3.0 / 8.7.5 | api, services |
| google-auth-library | 10.5.0 | 11.3.4 (temporary) | removed in T1.2 |
| @tanstack/react-router / router-cli / concurrently | — | 1.171.0 / 1.168.2 / 10.1.0 | web (T1.28) |
| corsair / @corsair-dev/gmail / @corsair-dev/googlecalendar | — | 0.2.69 / 0.1.16 / 0.1.11 (exact) | services (Phase 2, D76) |
| pg-boss | — | 12.41.0 (exact) | api (Phase 3, D81) |
| @tanstack/react-virtual | — | 3.14.33 (exact) | web (Phase 3) |
| later (checked, not installed) | — | motion 15.0.1, razorpay 2.9.8, openai 7.71.0, @google/genai 3.7.0, @anthropic-ai/sdk 1.17.0, react-hot-toast 2.6.1, pgvector 0.3.1, vitest 5.1.2 (peer vite ^6–8), @playwright/test 1.65.2, @axe-core/playwright 4.14.1, shadcn CLI 4.24.1, corsair 0.2.63 + plugins (TRACKER), @corsair-dev/mcp 0.1.147 (only if Q19 = keep) | re-check with `npm view` at install time |

## Starter facts (verified from the real repo; corrected 2026-12-07)
- API: Express 5 + tRPC 11 + trpc-to-openapi + Scalar at `/docs`, `/openapi.json`; tRPC at `/trpc`, REST at `/api`; port 8000; CommonJS build via tsup; strings "Streamyst" ×3 in `server.ts`.
- Web: `~/*` path alias; `env.js` via `@t3-oss/env-nextjs` (only `NEXT_PUBLIC_API_URL`); QueryClient `staleTime: Infinity`; ThemeProvider `defaultTheme="light"` while `<html className="dark">` is hard-coded; shadcn new-york, `iconLibrary: lucide`; 53 files in `components/ui/`.
- 20 shadcn files import lucide (accordion, breadcrumb, calendar, carousel, checkbox, command, context-menu, dialog, dropdown-menu, input-otp, menubar, navigation-menu, pagination, radio-group, resizable, select, sheet, sidebar, sonner, spinner) → Iconoir in T1.7.
- DB: `drizzle(env.DATABASE_URL)` with no pool config; `models/user.ts` defines `usersTable` (`full_name`, `email`, `email_verified`, `profile_image_url`, non-tz timestamps); `schema.ts` re-exports it; one migration `0000_dusty_morg.sql`.
- `services/user/index.ts` imports `usersTable` (unused) and reads the Google env defined in `services/env.ts`: the starter **does** typecheck (Rev 2 said otherwise).
- `auth` router **is** registered; no "Chai Forms" string; `hooks/api/health.ts` missing; Prettier `tabWidth: 2`; root `packageManager pnpm@9.0.0`.

## Commands
| Command | Purpose |
|---|---|
| `npm i -g pnpm@12.26.0` | install pnpm (Node 26 has no Corepack) |
| `pnpm install` | install (approved build scripts: esbuild, @swc/core) |
| `pnpm check-types` | `tsc --noEmit` in all 6 packages (web runs `next typegen` first) |
| `pnpm lint` | ESLint (web + api, `--max-warnings 0`) |
| `ngrok http 8000` + `CORSAIR_DELIVERY_URL` | lets the Corsair Hub deliver connects to your local API (SETUP §7b) |
| `pnpm format` / `pnpm format:check` | Prettier on code files (not Markdown); CI runs the check |
| `pnpm build` | api (tsup) + web (next build) |
| `pnpm dev` | web + api (+ `tsr watch` once T1.28 lands) |
| `./setup.sh` | first-time setup (after T1.3: `.env.example`, docker, migrate, seed); Git Bash/WSL on Windows |
| `docker compose up -d` | Postgres (+ pgvector after T1.11) |
| `pnpm --filter @repo/database db:init` | roles + extensions as superuser (`DATABASE_ADMIN_URL`); docker does this on first start |
| `pnpm db:generate` / `db:migrate` / `db:check` / `db:seed` | Drizzle: new migration / apply (app_migrator) / drift check (no DB needed) / idempotent seed (quotes) |
| `pnpm --filter @repo/database db:generate -- --custom --name=<x>` | empty migration for hand-written SQL (grants, RLS, triggers) |
| `pnpm test` | Vitest in every package (each builds its own `onedesk_test_<package>` DB; Postgres must be running) |
| `ngrok http 8000` | public URL for webhooks (set `NGROK_URL`) |

## Changelog
- 2026-12-24 — Phase 4B (writing events): gateway get / create / update / delete + `events.delete` override (D89), CalendarService createEvent / updateEvent / deleteEvent with history (D90), `calendar.createEvent` / `updateEvent` / `deleteEvent` (send limit), plain input messages from the tRPC formatter (D91), quick-create popover, event sheet, Edit / Delete in details, delete confirmation, n key, optimistic changes with Undo. Tests: services 264, trpc 180, web 331, api 42, database 18, logger 6. Checked in Chrome (light, dark, phone).
- 2026-12-24 — Phase 4A (Calendar reading): `calendar_events` (0011–0012, RLS), calendar gateway + fake, calendar/parse.ts, CalendarService (range, event, sync by reloading a range, import 30/180 days, preferences), `calendar-import` job, Calendar import queued on connect and copies removed on disconnect, dashboard meetings (today, upcoming, missed), `calendar.*` routes, /app/calendar (week grid, month grid, phone list, details popover, keys, prefetch either side). D86–D88. Tests: services 251, trpc 168, api 42, database 18, web 314, logger 6. Checked in Chrome (light, dark, phone).
- 2026-12-21 — Phase 3B (writing mail): `scheduled_actions` + `mail_uploads` tables (0009–0010, RLS), utils/mime.ts, ComposeService (reply/forward forms, drafts in Gmail, send with undo window, attachments, failure messages), createLabel, `gmail-send` delayed job + hourly upload clean-up, POST /uploads/attachments, `gmail.*` compose routes (send rate-limited), /app/compose, /app/drafts, reply/reply all/forward under the conversation, New label. D83–D85. Fixed: validated search keys could keep raw values (router merge). Tests: services 229, trpc 147, api 42, database 16, web 293, logger 6. Checked in Chrome (light, dark, phone); production build OK.
- 2026-12-17 — Fixed: settings left empty in `.env` (as in `.env.example`) no longer fail the env check; they count as not set. Test added.
- 2026-12-14 — Phase 3A (Gmail read side): `emails` / `email_priority` with RLS and full-text index, Gmail parsing (plain text only), GmailService (import 90 days / 2,000 messages, throttled sync, list by conversation, thread, labels, archive / trash / read / star / label with history), pg-boss job runner in the API (D81), import queued on connect, disconnect deletes copies (D82), dashboard mail counts from real data, `gmail.*` routes, Inbox page (virtualised list, tabs, folders, quick actions with Undo, keyboard) and conversation view. Fixed: 429 messages lost when two `@trpc/client` copies exist; page wider than the screen when a line was long. Tests: services 192, trpc 106, api 36, database 14, web 268, logger 6. Checked in Chrome (light, dark, phone) with fake data; production build OK.
- 2026-12-11 — Phase 2 (T2.1–T2.5, T2.7, T2.8): Corsair client (0.2.69, pinned), `connected_accounts` with RLS, IntegrationsService + `integrations.*` routes, Hub delivery at `/api/corsair` (raw body, management paths 404), Connect apps page with the 3-step guide, return page, reconnect banner, sidebar status, setup checklist, `CORSAIR_*` settings (all or none) and SETUP §7b. Tests: services 146, trpc 61, api 33, database 12, web 243, logger 6. Checked in Chrome (light, dark, phone, guide, banner).
- 2026-12-09 — Phase 1 wrap-up: Settings "Where you're signed in" (T1.22), auth hand-off tests (T1.31), CI workflow (T1.32: mirror, format, types, lint, db:check, tests with pgvector Postgres, build, bundle secret scan) and a one-time Prettier format of the repo. Tests: web 222, services 82, trpc 40, api 22, database 11, logger 6. Every CI step run locally; Settings checked in Chrome (light, dark phone, confirm dialog).
- 2026-12-08 — Reference-B redesign (your request): palette v2 in both themes (35 contrast pairs each), app layout T1.29 (sidebar with account card, nav, Connected apps, user card, Settings, Log out; skip link; sticky top bar), dashboard rebuilt (KPI cards with dot sparklines and change vs last week, Your activity dot-matrix chart with Week/Month from `dashboard.summary.activity`, sortable Incoming mail table, Meetings/Missed cards), friendlier network error. Tests: services 82, trpc 40, web 193. Checked in Chrome (light, dark, phone, month view) with fake data; production build OK.
- 2026-12-08 — T1.28b dashboard: `dashboard.summary` (greeting from the user's zone, daily quote, AI actions this week, Gmail/Calendar parts ready for Phases 3–4), `user.syncTimeZone`, presence pings, greeting card / KPI row / Missed–Incoming–Upcoming columns with Connect empty states, skeleton. Tests: services 80, trpc 40, web 154. Checked in Chrome (light, dark, phone) with fake data.
- 2026-12-08 — T1.28 routing shell (route groups, TanStack Router under /app with typed routes, guard, loaders, intent preload, not-found/error/pending states, phase placeholders for every planned page, `useHealth`) and T1.30 React Query defaults. Web tests 138; dev watcher, signed-out deep links and production build checked.
- 2026-12-08 — T1.8: OneDesk palette (tokens as data + CSS), destructive/scrim/input tokens, theme toggle (Light/Dark/System, system default), contrast test (25 pairs × 2 themes) + hard-coded-colour guard; fixed tailwind-merge dropping colour classes next to type-scale classes. Web tests 115.
- 2026-12-07 — Web auth: Manrope self-hosted (T1.6), Iconoir everywhere (T1.7), Clerk provider + /app protection (T1.18), custom sign-up / sign-in / reset / SSO callback / continue / tasks pages (T1.19–T1.21), bearer tRPC client with one fresh-token retry (T1.25). Web tests 48. Production build verified; signed-out /app → /sign-in; unknown auth paths 404. Not yet run against a real Clerk instance.
- 2026-12-07 — Phase 1E backend auth: Clerk client (session-token category, issuer, azp; throws caught → 401), HistoryService, AuthService (verify, sessions, revoke), UserService (tenant resolution, profile sync, touch, account deletion incl. Corsair rows), idempotent Clerk webhooks, tRPC lazy auth context + protected/rate-limited/admin procedures, `auth.*` and `user.*` routes, `/webhooks/clerk` raw-body route, admin-only production docs. Tests: services 64, trpc 30, api 22 (+ logger 6, database 11, web 3). Built api smoke-tested (401 bad webhook, 401 anon, no secrets in logs).
- 2026-12-07 — Step A sync: planning docs added to the repo; contradictions from the brief fixed (palette tokens wording, react-hot-toast, Prettier 2, pnpm 9 → 12.26, no "Chai Forms", `auth` router registered, missing `hooks/api/health.ts`, reference images received, stale T0.4 blocker removed, reconciliation decided, Home first in nav, route list incl. `/app`, `/app/settings/ai-key`, `/app/settings/billing`, vendor list + `@anthropic-ai/sdk`/`razorpay`, `LOGGER_LEVEL`, AI-key copy softened, versions refreshed, `dashboard`/`billing`/`realtime` modules); Q14–Q17 defaults recorded; cross-platform rules added; Corsair 0.2.63 re-verified (Q18–Q22 raised); `docs/SETUP.md` added.
- 2026-12-07 — T1.5 done: pnpm 12.26.0 / Node 26.14.0, all deps newest compatible, TS 6 tsconfig fixes, tRPC → tanstack-react-query, resizable v4, Recharts 3 chart types, react-hooks 7 fixes, api ESLint config. check-types / lint / build green; api smoke-tested.
- 2026-12-07 — Repo rebuilt from the starter dump into git (`main`): baseline commit of the untouched starter + `.gitignore`.
- 2026-11-01 — Revision 2: applied your answers (OneDesk, Option A tools, reconciliation sync, pg-boss, SSE subscriptions, follow-ups 2/3 + confirm dialog, Razorpay billing, anonymised feature requests, Scalar prod policy, exactOptionalPropertyTypes, Pro-only app key, poster palette, react-hot-toast, dashboard + ⌘J overview, Claude BYOK from the reference UI). Audited the starter; built the dependency matrix with peer checks; measured palette contrast.
- 2026-10-27 — Step 0: read Corsair docs, inspected `@corsair-dev/*` packages, Clerk `verifyToken` docs, EvilCharts registry, current versions. Created PRD, ARCHITECTURE, DESIGN, SECURITY, MEMORY, RULES, CLAUDE, TRACKER.