# Architecture

> Status: Revision 3 (2026-12-07). Step A sync: contradictions listed in the 2026-12-07 brief fixed, Corsair re-verified against the `corsair@0.2.63` package source, starter facts corrected (§14c), cross-platform rules added (§17). Q18–Q22 decided on 2026-12-07 (recommended defaults; TRACKER).
> Revision 2 (2026-11-01) was built on facts verified on 2026-10-27 from docs.corsair.dev, the published `@corsair-dev/*` npm packages, Clerk docs and the EvilCharts registry.

## 1. System overview

```mermaid
flowchart LR
  subgraph Browser
    PUB[Next.js public pages<br/>/, /how-it-works, /sign-in, /sign-up]
    SPA[TanStack Router SPA<br/>/app/*]
  end
  subgraph Web["apps/web (Next.js)"]
    MW[Clerk middleware<br/>protects /app/*]
  end
  subgraph API["apps/api (Express 5)"]
    SEC[helmet + CORS + rate limit]
    TRPC[tRPC 11 router<br/>+ OpenAPI / Scalar]
    WH[/webhooks/clerk, /webhooks/razorpay<br/>/api/corsair delivery/]
    JOBS[Background jobs<br/>backfill, embed, classify,<br/>watch renewal, undo-send]
  end
  subgraph PKG["packages/*"]
    SVC[services: one module per feature]
    CL[services/clients: Corsair, Clerk, OpenAI,<br/>Gemini, Anthropic, Razorpay]
    DB[(Postgres 17 + pgvector<br/>app tables + corsair_* tables)]
  end
  CLERK[(Clerk)]
  HUB[(Corsair Hub<br/>connect pages, OAuth relay)]
  G[(Google APIs / Slack / GitHub / Jira)]
  LLM[(OpenAI / Gemini / Anthropic)]
  RZ[(Razorpay)]

  PUB --> MW --> SPA
  SPA -- "Bearer JWT (tRPC)" --> SEC --> TRPC --> SVC --> DB
  SVC --> CL
  CL --> G
  CL --> LLM
  CL --> CLERK
  CL --> RZ
  RZ -- signed webhook --> WH
  TRPC -- "SSE: realtime.events" --> SPA
  SPA -- sign-in --> CLERK
  CLERK -- svix webhook --> WH
  HUB -- signed delivery --> WH
  G -- webhooks / PubSub --> HUB --> WH
  WH --> SVC
  JOBS --> SVC
```

Key principles:
1. **Business logic lives only in `packages/services/<module>`.** `apps/api` is a shell; tRPC routes are thin.
2. **Every service method takes `userId` from the tRPC context**, never from input.
3. **Vendors only through `packages/services/clients/*`.**
4. **UI reads our Postgres tables**, never third-party APIs, so lists render instantly.

## 2. Module map

| Module | DB model | Service | Client(s) | tRPC route | Web hooks / UI | Route |
|---|---|---|---|---|---|---|
| `user` | `users` | profile, upsertFromClerk, touch (`last_seen_at`), deleteAccount | clerk | `user.*` | `hooks/api/user.ts` | — |
| `auth` | — | session info, session list/revoke | clerk | `auth.me`, `auth.sessions`, `auth.revokeSession` | `components/auth/*` | `(auth)` |
| `integrations` | `connected_accounts` | connect link, status, disconnect, guides | corsair | `integrations.*` | `components/integrations/*` | `/app/integrations` |
| `gmail` | `emails`, `email_priority` | list/get/send/reply/archive/labels/drafts, sync, projection | corsair | `gmail.*` | `components/gmail/*` | `/app/inbox`, `/app/inbox/$threadId`, `/app/compose` |
| `calendar` | `calendar_events` | list/create/update/delete, Meet link, sync | corsair | `calendar.*` | `components/calendar/*` | `/app/calendar` |
| `drive` | — (read live) | list/search/open | corsair (`AppsGateway`) | `drive.*` | `components/apps/drive-page.tsx` | `/app/apps/drive` |
| `sheets` | — | list/tabs/read/append | " | `sheets.*` | `components/apps/sheets-page.tsx` | `/app/apps/sheets` |
| `docs` | — | list/read/create | " | `docs.*` | `components/apps/docs-page.tsx` | `/app/apps/docs` |
| `meet` | — | create space, recent records | " | `meet.*` | `components/apps/meet-page.tsx` | `/app/apps/meet` |
| `slack` | — | channels, messages, post | " | `slack.*` | `components/apps/slack-page.tsx` | `/app/apps/slack` |
| `github` | — | issues/PRs, create issue | " | `github.*` | `components/apps/github-page.tsx` | `/app/apps/github` |
| `jira` | — | issues, projects, moves, create/transition | " | `jira.*` | `components/apps/jira-page.tsx` | `/app/apps/jira` |
| `ai` | `ai_keys`, `agent_sessions`, `agent_messages`, `ai_provider_catalog` | keys (BYOK: OpenAI, Gemini, Anthropic), key check, priority classifier, agent loop, follow-up limiter | openai, gemini, anthropic, corsair | `ai.*` | `components/ai/*` | `/app/ai`, `/app/settings/ai-key` |
| `dashboard` | `quotes` | greeting context, daily quote, missed/incoming/upcoming summary, overview search | — (reads gmail/calendar services) | `dashboard.*` | `components/dashboard/*` | `/app` (index) |
| `billing` | `plan_limits`, `ai_usage`, `subscriptions`, `payments` | overview, Razorpay Checkout start/confirm, cancel, webhook handling, stop on account deletion (usage limits live in `AiService.run`, D93) | razorpay (`clients/razorpay.ts`) | `billing.*` | `components/billing/*` | `/app/settings/billing` |
| `search` | `embeddings` | friendly-filter → Gmail query, local FTS, vector search, hybrid merge | corsair, openai/gemini (embeddings) | `search.*` | `components/search/*` | `/app/search` |
| `history` | `history_log` | log, list, stats; undo in `history/undo.ts` | — | `history.*` | `components/history/*` | `/app/history` |
| `feature-requests` | `feature_requests`, `feature_votes` | create, vote, list, set status (admin) | — | `featureRequests.*` | `components/requests/*` | `/app/requests` |
| `settings` | `user_settings` | get/update (recorded, undoable), restore | — | `settings.*` | `components/settings/*` | `/app/settings` |
| `webhooks` | `webhook_events`, `scheduled_actions` | idempotency, dispatch to modules | corsair, clerk (svix), razorpay | Express routes (not tRPC) | — | — |
| `realtime` | — | per-user event stream: Postgres `LISTEN/NOTIFY` → tRPC SSE subscription | — | `realtime.events` (subscription), `realtime.reconcile` | `hooks/use-realtime.ts` (mounted once in the `/app` root route) | — |

Shared helpers in `packages/services/utils/`: `crypto.ts` (AES-256-GCM), `pagination.ts` (cursor), `dates.ts` (tz, ranges), `redact.ts` (log redaction), `db-context.ts` (RLS transaction wrapper `withUserTx`), `errors.ts` (`AppError` subclasses), `mime.ts` (RFC 2822 builder).

### 2.1 Module layout (example: `gmail`)

```
packages/database/models/gmail.ts            # emails, email_priority tables
packages/services/gmail/model.ts             # zod schemas + types
packages/services/gmail/index.ts             # GmailService (no HTTP/tRPC)
packages/services/clients/corsair.ts         # the ONLY place that imports corsair / @corsair-dev/*
packages/trpc/server/routes/gmail/route.ts   # thin router, generatePath + .meta({ openapi })
apps/web/hooks/api/gmail.ts                  # React Query hooks
apps/web/components/gmail/*                  # UI
apps/web/router/routes/app/inbox/*           # TanStack routes
```

Adding an integration = new module folder set + one line in `server/index.ts` + one line in `server/services/index.ts` + plugin registration in `clients/corsair.ts`.

## 3. Routing split (Next.js + TanStack Router)

```
apps/web/app/
  (landing)/page.tsx                 -> /
  (landing)/how-it-works/page.tsx    -> /how-it-works
  (auth)/sign-in/[[...sign-in]]/page.tsx   -> /sign-in, /sign-in/sso-callback, /sign-in/factor-one ...
  (auth)/sign-up/[[...sign-up]]/page.tsx   -> /sign-up, /sign-up/verify ...
  (app)/app/[[...slug]]/page.tsx     -> /app and EVERY /app/* path
apps/web/router/
  index.tsx          # createRouter({ routeTree, basepath: '/app', context: { queryClient, trpc, auth } })
  app-root.tsx       # client component mounting <RouterProvider>
  routeTree.gen.ts   # generated by @tanstack/router-cli
  routes/            # file-based routes (relative to basepath)
```

How conflicts are avoided:
- Next only knows four route groups. The optional catch-all `[[...slug]]` under `app/(app)/app/` owns **all** of `/app` and `/app/**`, so Next never 404s a deep link. Next never routes inside `/app`.
- That page renders a client component that `dynamic(() => import('~/router/app-root'), { ssr: false })` and mounts `<RouterProvider>`. TanStack Router reads `window.location`, strips `basepath: '/app'`, and resolves its own route tree.
- Inside the SPA we only use TanStack `<Link>` (with `preload="intent"`). Links out to public pages use plain `<a href>` (full navigation), so the two routers never fight over history.
- No public Next route lives under `/app`, and no TanStack route lives outside it.
- **Gotcha:** `@tanstack/router-plugin` supports Vite/Webpack/Rspack/esbuild but not Turbopack, which Next 16 uses. We generate the route tree with `@tanstack/router-cli` (`tsr watch` in `dev`, `tsr generate` in `build`). Recorded in MEMORY.md.
- **As built (T1.28):** `app/(app)/app/[[...slug]]/app-entry.tsx` loads `router/app-root.tsx` with `ssr: false`; `router/context.ts` holds `RouterContext` (`queryClient`, `trpc`, `auth.isSignedIn`) and `signInHref`; `router/index.tsx` exports `createAppRouter(context, history?)` (`basepath: '/app'`, `trailingSlash: 'never'`, `defaultPreload: 'intent'`, `defaultPreloadStaleTime: 0`, pending/not-found/error components in `components/app/route-states.tsx`). Config: `apps/web/tsr.config.json`. Scripts: `dev` = `tsr generate` then `tsr watch` + `next dev` (via `concurrently`), `build`/`check-types` run `tsr generate` first; `pnpm --filter web routes` regenerates by hand. `routeTree.gen.ts` is committed and excluded from Prettier. Pages that later phases build render `components/app/coming-soon.tsx` naming their phase.

**As built (Phase 9, D113):** the root layout has only `ThemeProviders` (next-themes + icon defaults). `ClerkProvider` and `GlobalProviders` (React Query, tRPC client, toaster) live in `providers/auth.tsx`, used by the `(auth)` and `(app)` layouts, so `/` and `/how-it-works` load no Clerk JS and never call the API. `(landing)/layout.tsx` adds the public header and footer (`components/site/*`) and `MotionConfig reducedMotion="user"`. `next.config.js` sends the security headers on every path (`lib/security-headers.js`, D114). `app/icon.svg` is the favicon.

Signed-in routes: `/app` (dashboard, index; landing route after sign-in), `/app/inbox`, `/app/inbox/$threadId`, `/app/compose`, `/app/calendar`, `/app/integrations`, `/app/ai`, `/app/history`, `/app/requests`, `/app/search`, `/app/settings`, `/app/settings/ai-key`, `/app/settings/billing`. Every `/app/*` URL is deep-linkable.

Route guards: the root `/app` route's `beforeLoad` reads Clerk state (`useAuth` passed via router context). No session → `throw redirect({ href: '/sign-in?redirect_url=' + location.href })`. Clerk middleware also protects `/app(.*)` server-side (defence in depth).

Loaders prefetch with `queryClient.ensureQueryData(trpc.<module>.<proc>.queryOptions(...))`, so hover-prefetch (`preload="intent"`) warms React Query before the click.

## 4. Auth and JWT flow

```mermaid
sequenceDiagram
  participant U as User
  participant W as Web (Clerk JS)
  participant C as Clerk
  participant A as API (tRPC context)
  participant D as Postgres
  U->>W: Sign in (Google or email+password)
  W->>C: useSignIn / OAuth redirect
  C-->>W: session (short-lived session JWT, auto-refreshed)
  W->>W: getToken() per request (Clerk caches + refreshes)
  W->>A: POST /trpc/... Authorization: Bearer <JWT>
  A->>A: verifyToken(jwt, {jwtKey, authorizedParties:[WEB_URL], audience?})
  A->>A: check iss === CLERK_ISSUER, exp/nbf (lib), sub present
  alt invalid / expired / forged
    A-->>W: 401 UNAUTHORIZED
    W->>W: getToken({skipCache:true}) and retry once
    W-->>U: still 401 -> redirect /sign-in
  else valid
    A->>D: lazy upsert users (clerk_id) -> internal uuid
    A->>A: ctx = { userId, clerkId, sessionId }
  end
  C-->>A: webhooks user.created/updated/deleted (Svix-signed)
```

- Verification uses `@clerk/backend` `verifyToken` with `jwtKey` (networkless PEM). It validates signature, `exp`, `nbf` (5 s skew), `azp` via `authorizedParties`, and `aud` if configured. It has **no issuer option**, so we add an explicit `iss === CLERK_ISSUER` check.
- We never `jwt.decode` without verifying.
- `context.ts` stays transport-agnostic: it extracts the bearer token, calls `AuthService.verify()` (in `packages/services/auth`, which uses `clients/clerk.ts`), then `UserService.upsertFromClerk()` (cached per process for 60 s by `clerkId` to avoid a DB write on every call).
- Custom JWT template **[optional]**: only if we need `email` in the token for the lazy upsert. Default: fetch the Clerk user once on first upsert instead.

## 5. Corsair integration flow

Facts (docs + packages, re-verified against `corsair@0.2.63` on 2026-12-07): `createCorsair({ multiTenancy: true, database, kek, hub, plugins, permissions })`; every call goes through `corsair.withTenant(id)`; Corsair stores credentials (encrypted with its KEK) and synced data in five `corsair_*` tables; `*.api.*` = live call (and upserts cache), `*.db.*` = local read; Hub hosts connect pages/OAuth callbacks and delivers results to our `/api/corsair` route.

- **Tenant ID = our `users.id` (uuid as text).** Never Clerk ID, so Clerk ID changes can't orphan data.
- Corsair uses its own connection (same database, role `app_corsair`, `CORSAIR_DATABASE_URL`), created in `clients/corsair.ts`, the only file that imports `corsair` / `@corsair-dev/*`. In 0.2 `database` accepts a `pg` Pool, a postgres.js `Sql`, a Kysely instance or better-sqlite3 (corsair now depends on kysely + kysely-postgres-js internally); we keep a `pg` Pool.
- **Security:** the management handler exposes `GET /tenants` etc. **without auth**. We mount only what Hub needs publicly (delivery at the base path) and reject management subpaths at the Express layer; all management actions (`connect.createLink`, `connectionStatus.get`) go through `corsair.manage.*` in-process from `IntegrationsService`, behind `protectedProcedure`.
- Mount (built, T2.2): `apps/api/src/corsair.ts` at `/api/corsair`, before the `/api` OpenAPI mount. Only `POST /` (Hub delivery) is served, with the **raw** body (Corsair 0.2.69 checks the Hub's HMAC over the exact bytes, D77); every other path, including Corsair's unauthenticated management routes, is a 404; 503 when the server has no Corsair keys. Pinned to `corsair@0.2.69` (D76).
- **Corsair 0.2 changes that affect us (verified in the package types):**
  - The top-level `approval` option is renamed `permissions` (old name deprecated). Global options unchanged: `timeout`, `onTimeout`, `mode: 'synchronous' | 'asynchronous'`. Plugin modes are `open | cautious | strict | readonly`; policies `allow | deny | require_approval`.
  - `manage` gained `disconnect({ plugin, tenantId, account? })`, used by `IntegrationsService.disconnect`.
  - `withTenant(id, { connectLinks })`: by default a call to an unconnected app mints a connect link and spends the Hub's hourly link allowance. Background jobs pass `{ connectLinks: false }` and get a plain `AuthMissingError`.
  - `multiAccount` (default off: one account per tenant and plugin) matches our `UNIQUE (user_id, provider)`; keep it off.
  - `createConnectLink` input is `{ plugin, tenantId, oauthMode?: 'byo' | 'managed', providerName? }`. There is **no per-link return URL**: the Hub sends people back to one project-wide `hub.redirectURL`. **[DONE D75, replaces Q18's API route]**: it points at the web page `/app/integrations/return`; the page calls `integrations.finishConnect` (signed in), which settles the status and returns the `returnTo` saved on the pending `connected_accounts` row (validated against the allowlist in §17) once. An API route couldn't work: a browser redirect carries no token and the Hub adds no tenant.
  - `oauthMode`: `byo` uses our Google OAuth app (Google verification needed for restricted Gmail scopes), `managed` uses Corsair's. **[DECIDED Q22]**: `managed` in development; the production choice is made before launch (TRACKER, Blocked / to verify).
  - `encryptDataAtRest` (default off) encrypts cached entity documents and event payloads with the account data key; Corsair's own JSON filters and full-text index then can't see plaintext. We read from our projection, so it is **on** **[DECIDED Q20]**.
  - `hub.tunnel`: a `ck_dev_` key opens its own dev tunnel (frpc) automatically; we set `tunnel: false` **[DECIDED Q21]**, see §7.
  - `hub.allowWorkflowExecution` evaluates Hub-delivered workflow code in-process. It stays **off** (same reasoning as `run_script`, §9.3). New `chats`, `runs` and `workflows` namespaces are not used.

```mermaid
sequenceDiagram
  participant U as User
  participant SPA
  participant API as integrations.connect
  participant CS as Corsair (in-process)
  participant HUB as Corsair Hub
  participant G as Google
  U->>SPA: Click "Connect Gmail"
  SPA->>API: integrations.createConnectLink({provider:'gmail', returnTo})
  API->>CS: manage.connect.createLink({plugin:'gmail', tenantId:userId})
  CS-->>API: { connectUrl, expiresAt }
  API->>API: check returnTo against allowlist; connected_accounts.status = 'connecting' + returnTo; history log
  SPA->>HUB: window.location = connectUrl
  HUB->>G: OAuth consent
  G-->>HUB: code
  HUB->>CS: signed POST delivery -> /api/corsair (tokens stored encrypted in OUR DB)
  HUB-->>SPA: redirect to hub.redirectURL = /app/integrations/return (project-wide) [D75]
  SPA->>API: integrations.finishConnect (bearer token)
  API->>CS: manage.connectionStatus.get({tenantId})
  API->>API: status='connected' + history; hand back the stored returnTo once
  SPA->>SPA: go to returnTo (a page in the app; later a mobile deep link)
  Note over API: backfill + webhook subscribe arrive with Phase 3/4 (D79)
```

Plugin registration (single place, `clients/corsair.ts`): `gmail`, `googlecalendar`, `googlemeet`, `googledrive`, `googlesheets`, `googledocs`, `slack`, `github`, `jira`. All nine exist on npm and accept `corsair@0.2.63` as a peer (verified 2026-12-07): gmail 0.1.14, googlecalendar 0.1.11, googlemeet 0.1.3, googledrive 0.1.10, googlesheets 0.1.11, googledocs 0.1.7 (needs corsair ≥ 0.2.13), slack 0.1.14, github 0.1.24, jira 0.1.9. Docs and Meet are still missing from the public catalog page; their endpoints are exercised in Phase 6.

**As built (Phase 6, D97):** the seven app plugins are registered `cautious` and reached only through `AppsGateway.call(tenantId, plugin, endpoint, args)`, which refuses any endpoint not in `APP_ENDPOINTS` and calls `withTenant(tenantId, { connectLinks: false })`. Each module (`packages/services/<app>/index.ts`) has zod input/output schemas, turns raw answers into small shapes (no raw JSON reaches the web or the model) and goes through `AppClient` (`apps/shared.ts`): connected check → call → plain-language error → History `app_action`. Assistant tools for these apps live in `ai/app-tools.ts` (offered only for connected apps); writes are made as the assistant, held by Corsair and run on Approve exactly as for mail (D94).

Permissions (Corsair): every plugin uses `mode: 'strict'` (reads allow, writes `require_approval`, destructive `deny`), with explicit overrides for user-initiated UI writes (see §9.3). Global `permissions: { mode: 'asynchronous', timeout: '15m', onTimeout: 'deny' }`.

## 6. Caching and prefetch strategy

Two cache layers:

1. **Corsair cache (`corsair_entities`)** — Corsair's sync engine. Every API call and webhook upserts here automatically. JSONB, keyed by account, no FK to our users, no RLS.
2. **Our projection (`emails`, `calendar_events`)** — typed, indexed, FK'd, RLS-protected tables that the UI reads. Filled by:
   - initial **backfill job** on connect (Gmail: last 90 days / 2,000 messages, paged; Calendar: −30 to +180 days),
   - Corsair **webhook after-hooks** (`webhookHooks.*.after`) → `GmailService.projectMessage()` / `CalendarService.projectEvent()`,
   - our own **write paths** (send/archive/etc. update the row in the same transaction as the history log).

**As built (Phase 4B, 2026-12-24, D90):** creating an event is two calls because Corsair's `events.create` drops query parameters: `events.create` (no guests, no Meet), then, when there are guests or Meet, `events.update` with the attendees, `sendUpdates: all` and `conferenceData.createRequest` (`conferenceDataVersion: 1`); if the second call fails the event is deleted again. Editing reads the event with `events.get` and sends it back whole (PUT) with only the form's fields changed. Our row and the `history_log` entry are written in one transaction after Google answers.

**As built (Phase 4A, 2026-12-24, D86):** connecting Google Calendar queues `calendar-import`, which reads 30 days back and 180 ahead (`events.getMany`, `singleEvents`, pages of 250) and sets `backfilled_at`. `calendar.sync` takes the range on screen: OneDesk's copy is shown at once, then that range is read again from Google (a day wider each side, so all-day events in any zone come along), new and changed events are saved (compared by etag) and ours that Google no longer has in the range are deleted; at most once a minute per range per API instance. The plugin has no sync token, so this replaces the reconciliation sync for Calendar.

**As built (Phase 3A, 2026-12-14):** connecting Gmail queues `gmail-import` (§8), which copies the last 90 days / 2,000 messages (metadata pages, bodies fetched per message) and sets `connected_accounts.backfilled_at`. `gmail.sync` runs when the inbox opens and when the window regains focus (at most once a minute per person): it lists `after:<last sync − 1 h> -in:drafts` (up to 300 new) and re-checks the newest 200 INBOX / UNREAD ids, because the Gmail plugin has no history API. Opening a conversation fetches it from Gmail and refreshes the rows; if Gmail can't be reached the saved copy is shown with a notice. Webhook after-hooks arrive with realtime (Phase 8).

Why both: you required `emails`/`calendar_events` with `user_id` FKs, composite indexes, priority and embeddings joins, and RLS. Corsair's generic JSONB table cannot provide those. Corsair remains the single sync source; our tables are a projection.

Client side (React Query: `apps/web/lib/query-client.ts` — `createQueryClient()` with the defaults below, `QUERY_TIMES` for the per-query rows, `shouldRetry` never retrying 4xx; mutations never retry):

| Query | staleTime | gcTime | Notes |
|---|---|---|---|
| `gmail.list` | 30 s | 30 min | `placeholderData: keepPreviousData`; infinite query, cursor pagination |
| `gmail.thread` | 5 min | 30 min | prefetched on row hover / `j`/`k` focus |
| `gmail.labels` | 10 min | 1 h | |
| `calendar.range` | 60 s | 30 min | prefetch adjacent week/month |
| `integrations.status` | 5 min | 1 h | invalidated after connect |
| `history.list` / `history.stats` | 30 s | 10 min | |
| `featureRequests.list` | 60 s | 10 min | |
| `settings.get`, `auth.me` | 10 min | 1 h | |
| `search.*` | 0 | 5 min | keyed by normalised filters |
| defaults | 30 s | 10 min | `refetchOnWindowFocus: true`, `retry: 1` (no retry on 4xx) |

Realtime **[DECIDED: tRPC subscriptions over SSE]**: webhooks update Postgres and publish `{ userId, type: 'gmail.changed' | 'calendar.changed' | 'dashboard.changed' | 'billing.changed' }` via Postgres `LISTEN/NOTIFY` (works across API instances); `realtime.events` (a `protectedProcedure` subscription) streams only the caller's events; the client uses `splitLink` → `httpSubscriptionLink` and invalidates matching queries. EventSource cannot send headers, so the link passes the Clerk JWT via `connectionParams`/query on connect; the server verifies it exactly like the bearer header and re-checks expiry on a 60 s heartbeat (closes the stream when the token expires; the client reconnects with a fresh token).

**As built (Phase 8, D107, D108):** `RealtimeHub` in `packages/services/realtime`: `publish(userId, topic)` runs `pg_notify('onedesk_realtime', '{"u":…,"t":…}')`; each API instance has one `LISTEN` connection (`listen()` in `@repo/database`, reconnecting with backoff) and passes events to the open streams of that person only. Topics: `mail` (sync, import, push), `calendar`, `billing` (Razorpay webhook), `apps` (connect / disconnect), `ai`, `history`. The client (`createAppLinks`): `splitLink` → subscriptions over `httpSubscriptionLink` with a fresh token in `connectionParams`, `ai.sendStream` over `httpBatchStreamLink`, everything else as before. `use-realtime.ts` refetches the matching routers (`mail` → `gmail.*` + `dashboard.*`, `calendar` → `calendar.*` + `dashboard.*`, `billing` → `billing.*` + `auth.*`, …). The server pings every 15 s and ends the stream when the token expires; the browser starts it again with a fresh token. There is no polling left in the client.

Prefetch: TanStack loaders + `preload="intent"`; inbox prefetches the first 3 visible threads; calendar prefetches ±1 range. Lists virtualised with `@tanstack/react-virtual`.

Optimistic UI: archive/label/read/star/vote/feature-request update the cache immediately with rollback on error and a react-hot-toast notification with **Undo** (`lib/notify.ts`).

## 7. Webhook flow

```mermaid
sequenceDiagram
  participant G as Google (Pub/Sub / Calendar push)
  participant HUB as Corsair Hub
  participant API as Express /api/corsair/webhook?t=<webhook_token>
  participant WS as WebhooksService
  participant CS as Corsair processWebhook
  participant M as Gmail/CalendarService
  participant DB as Postgres
  G->>HUB: push notification
  HUB->>API: signed delivery
  API->>WS: resolve tenant from opaque webhook_token (users.webhook_token)
  WS->>DB: INSERT webhook_events ON CONFLICT (provider, event_id) DO NOTHING
  alt duplicate
    WS-->>API: 200 (skipped)
  else new
    WS->>CS: processWebhook(corsair, headers, body, {tenantId:userId})
    CS->>CS: verify signature, route plugin/action, upsert corsair_entities
    CS->>M: after-hook -> project into emails / calendar_events
    M->>DB: tx: upsert row + enqueue classify + embed
    WS->>DB: webhook_events.status='processed'
    WS-->>API: 200
  end
```

- Tenant in URL is an **opaque random token** (`users.webhook_token`), per Corsair's advice not to expose internal IDs.
- Clerk webhooks: `POST /webhooks/clerk`, **raw body** (`express.raw`) mounted before `express.json()` for that path, verified with `svix` (`svix-id`, `svix-timestamp`, `svix-signature`), idempotent on `svix-id`.
- **Gmail specifics (from `@corsair-dev/gmail` source):** real-time Gmail uses `users.watch` on **our Google Cloud Pub/Sub topic**; Hub verifies the Pub/Sub push JWT. Watches expire after ~7 days → `watch-renewal` job (daily). Calendar notification channels also expire → same job.
- **As built (Phase 8, D105, D106):** Corsair verifies the Hub's delivery and calls our `webhookHooks` (`gmail.messageChanged`, `googlecalendar.onEventChanged`) with the tenant. `notifyAppChange` → `WebhooksService.handleCorsairChange`: unknown tenant → refused; claim `webhook_events` (provider `corsair`, id = sha256 of provider + tenant + payload) → repeats skipped; queue `gmail-sync` / `calendar-sync` with `startAfter` 2 s and one job per person. The job runs the forced sync, then publishes `mail` / `calendar` and queues `embed-new` when something changed. In managed mode the Hub owns Gmail's watch and Calendar's channels (no renewal job here).
- Corsair docs say webhooks are **not guaranteed**. **[DECIDED]** one-off reconciliation sync (incremental, via Gmail `historyId` / Calendar `syncToken`) when the user opens the app after > 15 min away and when an integration is reconnected. No timers.
- Local testing: ngrok exposes `apps/api` (`ngrok http 8000`), `NGROK_URL` in `.env`; Clerk webhook endpoint points at `${NGROK_URL}/webhooks/clerk`; Hub dev delivery uses the tunnel (Hub docs: signed POST over a tunnel in dev). Steps in README. Corsair 0.2: a `ck_dev_` Hub key opens its own dev tunnel automatically (`hub.tunnel`); we set `tunnel: false` so one ngrok tunnel serves Hub, Clerk and Razorpay **[DECIDED Q21]**.

## 8. Background jobs

Needed for: backfill, priority classification, embeddings, watch renewal, undo-send delay, reconciliation.
**[DECIDED: pg-boss 12]** Postgres-backed queue in its own `pgboss` schema, started inside `apps/api` with the system DB role; retries, cron schedules (watch renewal daily), singleton keys (one backfill per account).

Jobs are thin wrappers that call service methods with an explicit `userId`.

**As built (Phase 3A, D81):** `apps/api/src/jobs.ts` starts pg-boss 12.41.0 after the server listens (`DATABASE_SYSTEM_URL`, schema `pgboss`, max 4 connections, `JOBS_ENABLED=false` to skip). Queues use the `stately` policy (one queued and one running job per key); work is validated with zod (`{ userId: uuid }`), retried 3 times with backoff, and expires after 30 minutes. Services never import pg-boss: they call `enqueueJob(name, data, { singletonKey })` from `packages/services/utils/jobs.ts`, which the API points at pg-boss (`setJobQueue`) and tests replace with a recording queue. Jobs so far: `gmail-import` (singleton key `gmail-import:<userId>`). Shutdown stops pg-boss before closing the database pool.

**Phase 4A (D86):** `calendar-import` (`{ userId }`, singleton key `calendar-import:<userId>`, 3 retries a minute apart, expires after 10 minutes) runs `CalendarService.importCalendar`; it is queued when Google Calendar becomes connected, and again by `calendar.sync` while `backfilled_at` is empty.

**Phase 5 (T5.2):** `classify-mail` (`{ userId }`, singleton key `classify-mail:<userId>`, 1 retry after 30 s, expires after 5 minutes) runs `PriorityService.classifyNew`; queued by `gmail.sync` and the Gmail import whenever they bring in new mail.

**Phase 3B (D84, D85):** `gmail-send` (`{ userId, actionId }`, singleton key `gmail-send:<actionId>`, `startAfter` = the person's undo seconds, retried every 5 s only when woken early, expires after 2 minutes) runs `ComposeService.runScheduledSend`; `mail-uploads-cleanup` is scheduled hourly (`17 * * * *`) and deletes uploads past their day. Each job's data is checked against its own zod schema. `JobQueue.runsJobs` says whether a worker is running; sends are refused when it isn't, so a server with `JOBS_ENABLED=false` never accepts a send it would drop.

**Phase 8:** `gmail-sync` / `calendar-sync` (`{ userId }`, 2 retries, 5 min) run `SyncService.runGmail` / `runCalendar` (14 days back, 90 ahead); `embed-new` (`{ userId }`, 1 retry, 10 min) runs `EmbeddingsService.embedNew` and queues itself again 30 s later (key `embed-new:<userId>:next`) while items are waiting. `gmail-import` / `calendar-import` now publish a live update when they finish and queue `embed-new`.

## 9. AI / agent flow

### 9.1 Providers and keys
- `clients/openai.ts`, `clients/gemini.ts`, `clients/anthropic.ts` behind one `LlmClient` interface in `clients/llm.ts` **(as built, 5A)**: `checkKey()` and `complete({ model, system, messages, maxTokens, json })`; plain `fetch`, no SDKs (D92). Tool calling and embeddings are added to the same interface in 5B/5C.
- `AiService.run(userId, metric, fn)` is the only way other services call AI: it picks the key (below), counts app-key use first, runs `fn(client, model)`, and turns provider failures into plain messages (D93).
- Key resolution **[DECIDED]**: (1) user's own key for the chosen provider (decrypted in memory for the call only; no daily limit) → (2) app OpenAI key **only if `plan='pro'`**, metered against `plan_limits` daily caps → (3) otherwise `AiUnavailableError` → UI shows "Add your AI key" / "Upgrade to Pro". Gemini and Claude BYO keys require Pro.
- Providers are data, not code: `ai.providers` returns id, display name, key console URL, key prefix hint, plan requirement, allowed models (from `ai_provider_catalog` config table seeded by migration), so the Your AI key page renders entirely from the API.
- "Check key": a minimal authenticated call per provider (OpenAI `models.list`, Gemini `models.list`, Anthropic `models.list`) with a 5 s timeout; the key is never stored until it passes.
- App AI (D120): `AI_APP_PROVIDER=gemini` (default) with `GEMINI_API_KEY`, model `gemini-3.5-flash-lite`; or `openai` with `OPENAI_API_KEY`, model `gpt-6-luna` (gpt-4o-mini shuts down 14 Jan 2027; D92). `AI_MODEL_DEFAULT` overrides the model and must belong to the provider (checked at start). Own keys choose from the provider's allowlist in `ai_provider_catalog.models` (a standard and a larger model each); the app key never uses anything but `AI_MODEL_DEFAULT`.
- Daily caps (as built, 5A): `plan_limits` (per plan: price, chats / classifications / embeddings per day) and `ai_usage` (user, local day, metric, count). Only app-key calls are counted; own keys have no cap.
- Embeddings: `text-embedding-3-small` (1536 dims). Gemini users: `gemini-embedding-001` with `outputDimensionality: 1536`. The `embeddings.model` column records which model produced each vector; search only compares vectors from the same model.

### 9.2 Priority classification
**As built (Phase 5):** a sync or import that brings new mail queues `classify-mail` (one per person at a time) → `PriorityService.classifyNew(userId)` takes the newest 20 unlabelled inbox emails of the last 3 days → one `AiService.run(userId, "classify", …)` per email with the JSON schema `{ level, reason }` on sender, subject and the first 2,000 characters (wrapped as untrusted data) → `email_priority` insert that never overwrites a person's own label → one `priority_assigned` history line per run. `gmail.setPriority({ threadId, level })` labels every message of a conversation `user_override`. Original plan:
Webhook/backfill → job `classify-email` → `AiService.classifyPriority(userId, emailId)` → LLM with JSON schema output `{ level, reason }` on subject + first 2,000 chars of body (HTML stripped, signatures/quotes trimmed) → `email_priority` upsert → history `priority_assigned` (aggregated, not one row per email; see §11). User overrides set `source='user_override'` and are never re-classified.

### 9.3 Agent chat and the Corsair MCP

**Security finding:** `@corsair-dev/mcp` exposes three generic tools: `list_operations`, `get_schema`, `run_script`. `run_script` executes model-written JavaScript via `new Function('corsair', code)` **inside our API process**. That code can read `process.env` (our `ENCRYPTION_KEY`, `CORSAIR_KEK`, `DATABASE_URL`, Clerk secret) and call `fetch`. The agent reads email bodies, so a malicious email could prompt-inject a `run_script` that exfiltrates secrets.

**[DECIDED: Option A]** Options considered:
- **A (recommended):** Use the Corsair MCP package for tool discovery and schemas (`buildCorsairToolDefs` / `get_schema` on a **tenant-scoped** `corsair.withTenant(userId)` object), but **do not expose `run_script`**. Instead the agent gets an allowlist of typed tools (`gmail_search`, `gmail_send`, `gmail_reply`, `calendar_find_free_time`, `calendar_create_event`, `drive_search`, `slack_post`, `github_create_issue`, `jira_create_issue`, …) generated from Corsair endpoint input schemas and executed through `tenant.<plugin>.api.*`.
  - **Corsair 0.2 update [DECIDED Q19]:** core `corsair` now exports `buildCorsairTools(corsair, { operations, tenantId })` (each tool is `{ name, operation, description, schema (zod), execute }`), plus `listOperations`, `getSchema`, `getInputSchema`. With an explicit `operations` allowlist and `tenantId: ctx.userId` this is Option A without installing `@corsair-dev/mcp` (0.1.147 bundles express 4, the MCP SDK and LangChain/Mastra/LlamaIndex adapters). Decided: use the core helpers; `@corsair-dev/mcp` is not installed.
- **B:** Use `run_script` but execute it in an isolated V8 sandbox (`isolated-vm`) with only a proxied tenant-scoped `corsair` object injected, `runOptions.readonly` for reads, and Corsair permissions gating writes. More moving parts and a native dependency.
- **C:** Use `run_script` as-is. **Not recommended.**

Confirmation (both A and B), **two steps [DECIDED]**: preview card → Approve → shadcn `alert-dialog` ("Send this email to sam@…?" / "Send invite to 2 people?") → execute. Details: write endpoints are `require_approval` in Corsair permissions. When the agent calls one, Corsair writes a `corsair_permissions` row with frozen args and returns a token. We store the token on the `agent_messages` row, render a **preview card** (recipients, subject, body, time, Meet link), and on **Approve** call `executePermission(corsair, token)` inside a transaction that also writes `history_log`. **Deny** sets status `denied`. **As built (Phase 3B):** the Send button saves a Gmail draft and the `gmail-send` job calls `drafts.send` after the undo window (D84); `drafts.create/update/send` are `write` risk, allowed in `cautious`; `drafts.delete` is `destructive` and allowed for people by one override (D83). The agent will run under `runAsAgent` (strict), where all of these need approval or are denied. Original plan: User-initiated UI actions (Send button in compose) bypass the agent and call `tenant.gmail.api.messages.send` directly after our own preview + undo-send window; we model these as Corsair overrides `allow` for those endpoints **only when called from the service with `source='user'`** (implemented via two Corsair permission profiles, or by calling the endpoint inside an approved permission we create ourselves — exact mechanism verified in Phase 2).

**As built (Phase 5, D94–D96):** `AgentService` (packages/services/ai/agent.ts). Tools (ai/tools.ts) are six typed OneDesk functions, not `buildCorsairTools`: `search_mail`, `read_mail`, `find_contact`, `list_events` read the person's RLS-protected copy; `draft_email` and `create_event` only propose. Each model step is JSON (`answer` / `question` / `tool` + `args_json`, D95), at most 8 steps and 3 proposals per message; tool results go back wrapped in `<untrusted_data>`. A proposal is written as the assistant (`runAsAgent`): the email is a Gmail draft OneDesk saves first, then `drafts.send` is held; an event's `events.create` is held. The token (from our approval link in Corsair's error) goes on the `agent_messages` row with the preview. `ai.approveAction` claims the row (pending → running), sets the Corsair record approved, runs `executePermission`, then records the send (Sent folder + history) or finishes the event (guests, Meet, saved, history), all as the assistant's with `agent_session_id`. `ai.denyAction` denies the hold and deletes the draft; `ai.editAction` updates the draft (same hold) or re-holds a changed event. Mail the assistant read is not stored: only the conversation and previews are.

```mermaid
sequenceDiagram
  participant U as User
  participant SPA as /app/ai
  participant AI as AiService.agentTurn
  participant L as LLM (own key or gpt-6-luna)
  participant T as Tool layer (tenant-scoped Corsair)
  participant DB as Postgres
  U->>SPA: "Invite friend@corsair.dev 9am next Thu + email him"
  SPA->>AI: ai.sendMessage({sessionId, text})
  AI->>DB: load session (followup_count), last N messages
  AI->>L: messages + tools (ask_user only if followup_count < MAX)
  L-->>AI: tool calls: calendar_create_event, gmail_send
  AI->>T: execute (write -> require_approval)
  T-->>AI: pending tokens + frozen args
  AI->>DB: agent_messages (pending_permission_token), session.status='awaiting_confirmation'
  AI-->>SPA: preview cards (event + email)
  U->>SPA: Approve all
  SPA->>AI: ai.confirm({sessionId, tokens})
  AI->>T: executePermission(token) x2
  AI->>DB: tx: history_log x2, session.status='completed'
  AI-->>SPA: done + links
```

### 9.4 Follow-up limit (enforced in code)
- `agent_sessions.followup_count smallint NOT NULL DEFAULT 0 CHECK (followup_count BETWEEN 0 AND 3)`; **[DECIDED]** `AI_MAX_FOLLOWUPS=2` by default (configurable up to 3; the CHECK is the hard ceiling).
- **As built:** a question is a step `kind`, not a tool (D95). Past the limit the system prompt forbids questions; a question anyway gets one "act now" message, then the reply stands as the answer without counting. Proposing an action resets the count to 0.
- Original plan: the model can only ask questions through an `ask_user` tool. When `followup_count >= MAX`, `ask_user` is **removed from the tool list** and the system message says to act with stated assumptions.
- If the model still replies with a question in plain text after the limit, the server detects it (no tool call + ends with `?` / classifier) and re-prompts once with `tool_choice: 'required'`; if it still fails, it returns a "Here is my best guess" preview built from what is known.
- Incrementing happens in the same transaction as saving the question; the CHECK constraint makes a 4th question impossible even with a bug.
- Unit + integration tests cover this (TRACKER T5.6).

## 10. Search flow

```mermaid
flowchart TB
  UI[Friendly filters: From, Date range, Has attachment, Label, Unread, free text] --> Z[zod SearchFilters]
  Z --> Q1[Local: Postgres FTS + filters on emails / calendar_events]
  Z --> Q2[Vector: embed text -> pgvector HNSW, WHERE user_id, same model]
  Z --> Q3[Remote: compile to Gmail q -> Corsair gmail.api.messages.list q]
  Q1 --> M[Reciprocal-rank fusion merge]
  Q2 --> M
  Q3 -->|arrives later, merged in| M
  M --> R[Results list grouped: Emails / Events]
```

- Friendly filters compile to Gmail operators server-side (`from:`, `after:`/`before:` as epoch seconds, `has:attachment`, `label:`, `is:unread`), with quoting/escaping in one tested function. Users never see operators.
- Local + vector return first (target < 1 s); remote Gmail results stream in after and are de-duplicated by `external_id` (remote hits outside the cache are also projected into `emails`).
- Vector search uses pgvector **0.8+** `hnsw.iterative_scan = relaxed_order` so the `user_id` filter does not starve HNSW results; `ef_search` tuned in Phase 8 with a 50k-row benchmark.
- **As built (Phase 8):** `search.query` (per-person "search" rate limit) runs three searches at once: **words** (`plainto_tsquery('simple')` on `emails.search_tsv` and the new `calendar_events.search_tsv`, filters in the person's own time zone), **meaning** (the query embedded with the person's model; `SET LOCAL hnsw.iterative_scan = relaxed_order`, `hnsw.ef_search = 100`; cosine distance ≤ 0.75; skipped with a note when no OpenAI/Gemini key and not Pro) and **Gmail** (compiled `q`, 20 ids, our copy where we have it, up to 10 older messages fetched as metadata; 2.5 s budget, then a note). Results merge by reciprocal rank (k = 60) and keep their sources. Mail-only filters (From, attachment, unread, label) leave events out. Dates go to Gmail as epoch seconds of the person's local midnight. Benchmark: D111. Remote results are not streamed in later; the whole answer waits for at most 2.5 s of Gmail.

## 11. History

`HistoryService.log(tx, userId, entry)` is called **inside the same transaction** as the action it records. Undo support per action:

| Action | Undo |
|---|---|
| email archived / labelled / trashed / marked read | Yes (inverse Corsair call) |
| email sent | Within the undo-send window only (scheduled send is cancelled); after that, No |
| event created | Yes (deletes event, sends cancellation if invites went out — warned in UI) |
| event updated | Yes (restore previous snapshot in `undo_payload`) |
| integration connected / disconnected | No (offer reconnect) |
| AI actions | As the underlying action |
| login / settings | No (settings: restore previous value = Yes) |

Bulk events (priority classification of 500 backfilled emails) are logged as **one** aggregated row with counts in `metadata`, so the log stays readable.

## 12. Data model

All app tables: `id uuid PK default gen_random_uuid()`, `created_at timestamptz NOT NULL default now()`, `updated_at timestamptz NOT NULL default now()` (auto-updated by a shared trigger `set_updated_at()`), `user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE` + index on user-owned tables.

### 12.0 Implementation notes (Phase 1, 2026-12-07)

- **Roles and extensions** come from `packages/database/init/01-roles-and-extensions.sql`, run once as a superuser: docker compose mounts it at `/docker-entrypoint-initdb.d`; elsewhere `pnpm --filter @repo/database db:init` (needs `DATABASE_ADMIN_URL`). Dev passwords only; production roles come from your infrastructure.
- **Migrations** run as `app_migrator`: `0000_extensions_and_helpers` (custom: extensions, `set_updated_at()`, `app_current_user_id()`), `0001_baseline` (generated from `schema.ts`), `0002_security` (custom: triggers, grants, RLS). Hand-written SQL lives only in `--custom` migrations so `db:check` stays meaningful.
- **RLS** policies use `app_current_user_id()` = `NULLIF(current_setting('app.current_user_id', true), '')::uuid`, because after a transaction-local `set_config` a pooled session keeps `''`.
- **Least privilege:** `app_user` may only `UPDATE (last_seen_at)` on `users`; profile fields, `plan` and `role` change through system paths (Clerk / Razorpay webhooks). Tenant resolution from a verified token (`clerk_id` → `users.id`) uses `app_system`, like webhooks.
- **Enums are created with the module that uses them** (Phase 1: `plan`, `user_role`, `theme`, `calendar_view`, `history_action`, `history_source`, `webhook_status`, plus `webhook_provider` (clerk, corsair, razorpay) for `webhook_events.provider`). The rest of §12.1 arrives with its module.
- `history_log.agent_session_id` has its FK (`ON DELETE SET NULL`) since migration 0015. `quotes.text` is UNIQUE so the seed is idempotent.
- `rate_limit_hits` (models/rate-limit.ts): UNLOGGED fixed-window counters for the production rate-limit store; app_system only, no RLS.
- Shared column helpers: `packages/database/columns.ts` (`idColumn`, `timestamps`, `citext`, base64url token default).
- **Auth path (T1.22–T1.27):** tRPC context = `{ requestId, getAuth() }`; `getAuth` verifies the bearer token once (AuthService) and resolves `users.id` (UserService, 60 s per-process cache). Webhooks: `apps/api/src/webhooks` (HTTP shell, raw body) → `WebhooksService` (verify → `webhook_events` claim → dispatch → processed/skipped/failed; failed rows are re-claimed on the sender's retry). Account deletion: one `app_system` transaction deletes `corsair_permissions`/`corsair_events`/`corsair_entities`/`corsair_accounts` for the tenant, then the user row (the rest cascades); Clerk's user is deleted after commit.
- **Compose (Phase 3B, 2026-12-21):** migrations `0009_compose` (generated: `scheduled_actions`, `mail_uploads`, two enums) and `0010_compose_security` (custom: triggers, grants, FORCE RLS). Attachments upload outside tRPC: `POST /uploads/attachments` in apps/api (raw body, 10 MB, bearer token, CORS allows `x-file-name`), because tRPC and /api keep their 1 MB JSON limit.
- **Gmail (Phase 3A, 2026-12-14):** migrations `0007_gmail` (generated) and `0008_gmail_security` (custom: `updated_at` triggers, grants to `app_user` and `app_system`, `FORCE` RLS with owner policies). `emails.body_text` holds plain text only (HTML is converted on import and never stored); `search_tsv` is generated (`simple` config: subject A, sender B, snippet C, first 20,000 characters of the body D). `connected_accounts.backfilled_at` records a finished import. Drafts are never copied.
- **Tests:** every package with DB tests gets `onedesk_test_<package>`; auth helpers (`signTestSessionToken`, `signTestWebhook`, `installTestAuthEnv`) live in `@repo/services/testing`, config-safe values in `@repo/services/test-env`.

### 12.1 Enums
`plan` (free, pro) · `user_role` (user, admin) · `theme` (system, light, dark) · `calendar_view` (week, month) · `provider` (gmail, google_calendar, google_meet, google_drive, google_sheets, google_docs, slack, github, jira) · `integration_status` (not_connected, connecting, connected, needs_reconnect, error, disconnected) · `priority_level` (urgent, important, normal, low) · `priority_source` (ai, user_override) · `event_status` (confirmed, tentative, cancelled) · `ai_provider` (openai, gemini, anthropic) · `agent_session_status` (active, awaiting_confirmation, completed, cancelled) · `agent_role` (user, assistant, tool, system) · `history_action` (email_sent, email_replied, email_forwarded, email_archived, email_unarchived, email_labeled, email_unlabeled, email_trashed, email_restored, email_read_changed, draft_saved, event_created, event_updated, event_deleted, invite_sent, ai_session_started, ai_action, priority_assigned, priority_overridden, filter_applied, integration_connected, integration_disconnected, login, logout, session_revoked, settings_changed, ai_key_added, ai_key_removed, feature_requested, undo) · `history_source` (user, ai, system) · `feature_status` (open, planned, done) · `feature_category` (feature, feedback, bug) · `webhook_status` (received, processed, failed, skipped) · `scheduled_action_status` (pending, executed, cancelled, failed) · `subscription_status` (created, authenticated, active, pending, halted, cancelled, completed, expired) · `payment_status` (created, authorized, captured, failed, refunded) · `usage_metric` (ai_chat, ai_classify, ai_embed)

### 12.2 Tables (by model file)

| File | Table | Key columns | Constraints & indexes |
|---|---|---|---|
| `models/user.ts` | `users` | clerk_id text, email citext, first_name, last_name, image_url, plan, role, webhook_token text, last_seen_at timestamptz | UNIQUE clerk_id, UNIQUE email, UNIQUE webhook_token. **No password columns.** |
| `models/settings.ts` | `user_settings` | user_id PK/FK, theme, default_calendar_view (default week), week_starts_on smallint, timezone, undo_send_seconds smallint, shortcuts_enabled bool, custom_shortcuts jsonb, onboarding jsonb | CHECK week_starts_on 0–6; CHECK undo_send_seconds 0–30 |
| `models/integrations.ts` | `connected_accounts` | user_id, provider, status, account_email, corsair_account_id, scopes text[], return_to, connect_started_at, connected_at, last_synced_at, last_webhook_at, watch_expires_at, error_message | UNIQUE (user_id, provider); idx (user_id, status); CHECK return_to ≤ 2048, error_message ≤ 500; RLS owner policy; app_user SELECT/INSERT/UPDATE (no DELETE) (built T2.3, migrations 0005–0006) |
| `models/gmail.ts` | `emails` | user_id, connected_account_id FK CASCADE, external_id, thread_id, from_name, from_email, to_recipients jsonb, cc jsonb, subject, snippet, body_text (plain text, nullable), label_ids text[], is_unread, is_starred, is_archived, is_trashed, has_attachments, received_at, search_tsv tsvector GENERATED | UNIQUE (user_id, external_id); idx (user_id, received_at DESC); idx (user_id, thread_id); GIN label_ids; GIN search_tsv; partial idx (user_id, received_at DESC) WHERE is_unread; CHECK subject ≤ 2000; RLS owner policy (built T3.1, migrations 0007–0008) |
| `models/gmail.ts` | `email_priority` | email_id PK FK→emails CASCADE, user_id, level, reason, source, model, classified_at | idx (user_id, level); CHECK reason ≤ 500; RLS owner policy (built T3.1; filled by the assistant in Phase 5) |
| `models/calendar.ts` | `calendar_events` | user_id, connected_account_id, external_id, calendar_id, title, description, location, start_at, end_at, all_day, timezone, attendees jsonb, organizer_email, meet_url, status, recurrence jsonb, etag; **as built (0011–0012):** also is_organizer, my_response (`calendar_response`), html_link, recurring_event_id; status enum `calendar_event_status` (confirmed, tentative: cancelled events are deleted) | UNIQUE (user_id, external_id); idx (user_id, start_at); CHECK end_at >= start_at; title/location ≤ 1024, description ≤ 8192; meet_url and html_link https only; owner-only RLS (FORCE) |
| `models/search.ts` | `embeddings` | user_id, email_id FK NULL CASCADE, event_id FK NULL CASCADE, model, content_hash, embedding vector(1536) | CHECK exactly one of email_id/event_id; UNIQUE email_id, UNIQUE event_id (one vector per item; another model's vector is replaced); HNSW (embedding vector_cosine_ops); idx (user_id, model); owner-only RLS (built T8.7, migrations 0020–0021) |
| `models/ai.ts` | `ai_keys` | user_id, provider, ciphertext bytea, iv bytea, auth_tag bytea, key_version smallint, last4, last_used_at; **as built (0013–0014):** also model (chosen from the allowlist, null = standard) | UNIQUE (user_id, provider); CHECK iv 12 bytes, tag 16 bytes, last4 1–4, key_version ≥ 1; owner-only RLS (FORCE) |
| `models/ai.ts` | `ai_provider_catalog` | provider PK (`ai_provider`: openai, gemini, anthropic), display_name, console_url, key_prefix, required_plan, models jsonb `[{id,label,tier}]`, enabled, sort_order | Seeded by 0014; app_user may only read |
| `models/billing.ts` | `plan_limits` | plan PK, price_amount (paise), currency, razorpay_plan_id, ai_chat_per_day, ai_classify_per_day, ai_embed_per_day | Seeded free 0/0/0, pro ₹499 200/2,000/5,000 (D30); app_user may only read |
| `models/billing.ts` | `ai_usage` | user_id, day (YYYY-MM-DD, person's zone), metric (`ai_metric`: chat, classify, embed), count | UNIQUE (user_id, day, metric); owner-only RLS; app_user can't delete |
| `models/ai.ts` | `agent_sessions` | user_id, title, followup_count smallint, provider, model (as built 0015: no status column; a conversation's state is its messages) | CHECK followup_count 0–3, title ≤ 120; idx (user_id, updated_at); owner-only RLS |
| `models/ai.ts` | `agent_messages` | session_id FK CASCADE, user_id, role (`user` / `assistant` / `action`), content, action jsonb (the preview + what's needed to finish it), action_status (`pending` / `running` / `done` / `denied` / `failed` / `expired`), permission_token (Corsair's), error | idx (session_id, created_at), (permission_token); CHECK an action has action + status and only actions do; RLS: yours, and only into your own conversation |
| `models/history.ts` | `history_log` | user_id, action, source, summary, entity_type, entity_id, metadata jsonb (redacted), undoable bool, undo_payload jsonb, undone_at, agent_session_id FK SET NULL | idx (user_id, created_at DESC); idx (user_id, action, created_at DESC) |
| `models/feature-requests.ts` | `feature_requests` | user_id (author, **nullable, ON DELETE SET NULL**), title, description, category, status, vote_count int | CHECK vote_count >= 0; CHECK length(title) 3–120; idx (status, vote_count DESC) |
| `models/feature-requests.ts` | `feature_votes` | feature_request_id FK CASCADE, user_id | UNIQUE (feature_request_id, user_id) |
| `models/webhooks.ts` | `webhook_events` | provider, event_id, user_id NULL FK CASCADE, event_type, status, error, processed_at | UNIQUE (provider, event_id); idx (status, created_at) |
| `models/webhooks.ts` | `scheduled_actions` | user_id, kind (`send_email`), payload jsonb (ids only: draftId, threadId, uploadIds, subject ≤ 200, recipient addresses, mode), run_at, status (pending, running, done, cancelled, failed), error (short code), finished_at | idx (status, run_at); idx user_id; CHECK error ≤ 200; RLS owner policy; app_user SELECT/INSERT/UPDATE only (built T3.3, migrations 0009–0010) |
| `models/gmail.ts` | `mail_uploads` | user_id, filename (1–255), mime_type, size (≤ 10 MB, = octet_length(data)), data bytea, expires_at (now + 1 day) | idx user_id; idx expires_at; RLS owner policy (built T3.6, D85) |
| `models/dashboard.ts` | `quotes` | text, author, is_active, created_at (global, not user-owned; seeded; admin-editable) | CHECK length(text) 10–280; idx is_active |
| `models/billing.ts` | `plan_limits` | plan (PK), price_amount int (paise), currency, razorpay_plan_id, ai_chat_per_day, ai_classify_per_day, ai_embed_per_day, byok_providers text[] (global config) | CHECK amounts ≥ 0 |
| `models/billing.ts` | `ai_usage` | user_id, day date (user's local day), metric, count | UNIQUE (user_id, day, metric); CHECK count ≥ 0 |
| `models/billing.ts` | `subscriptions` | user_id, razorpay_subscription_id, razorpay_plan_id, status, current_start, current_end, cancel_at_period_end | UNIQUE razorpay_subscription_id; idx (user_id, status) |
| `models/billing.ts` | `payments` | user_id, subscription_id FK, razorpay_payment_id, amount int, currency, status, method, paid_at | UNIQUE razorpay_payment_id; idx (user_id, paid_at DESC) |
| `models/ai.ts` | `ai_provider_catalog` | provider (PK), display_name, console_url, key_prefix, required_plan, models jsonb (allowlist), enabled (global config) | — |
| `models/corsair.ts` | `corsair_integrations`, `corsair_accounts`, `corsair_entities`, `corsair_events`, `corsair_permissions` | exactly Corsair's documented schema | plus our added indexes: corsair_accounts(tenant_id, integration_id), corsair_entities(account_id, entity_type, entity_id), corsair_permissions(token) |

Note on `feature_requests` **[DECIDED: keep, anonymised]**: `user_id` is nullable with `ON DELETE SET NULL`, so a deleted user's requests stay on the board as "Former user". This is the one documented exception to the user-owned CASCADE rule; their votes are still deleted (CASCADE) and `vote_count` is recomputed in the same transaction.

### 12.3 ER diagram

```mermaid
erDiagram
  users ||--|| user_settings : has
  users ||--o{ connected_accounts : connects
  users ||--o{ emails : owns
  connected_accounts ||--o{ emails : source
  emails ||--o| email_priority : classified
  users ||--o{ calendar_events : owns
  connected_accounts ||--o{ calendar_events : source
  users ||--o{ embeddings : owns
  emails ||--o{ embeddings : embedded
  calendar_events ||--o{ embeddings : embedded
  users ||--o{ ai_keys : stores
  users ||--o{ agent_sessions : chats
  agent_sessions ||--o{ agent_messages : contains
  users ||--o{ history_log : records
  agent_sessions |o--o{ history_log : caused
  feature_requests ||--o{ feature_votes : receives
  users ||--o{ feature_votes : casts
  users |o--o{ webhook_events : about
  users ||--o{ scheduled_actions : schedules
  users ||--o{ ai_usage : meters
  users ||--o{ subscriptions : buys
  subscriptions ||--o{ payments : bills
  users |o--o{ feature_requests : "authors (SET NULL)"
  users ||..o{ corsair_accounts : "tenant_id (text, no FK)"
  corsair_accounts ||--o{ corsair_entities : syncs
  corsair_accounts ||--o{ corsair_events : logs
```

## 13. Multi-tenancy and isolation (defence in depth)

1. **Context:** `userId` only from the verified JWT → DB lookup.
2. **Services:** every query filters `user_id = $userId` explicitly.
3. **Postgres RLS (chosen):** `ENABLE` + `FORCE ROW LEVEL SECURITY` on every user-owned table with policy `user_id = current_setting('app.current_user_id', true)::uuid`. `feature_requests` / `feature_votes`: SELECT open to all authenticated users; INSERT/UPDATE/DELETE own rows only; status changes via admin role path.
   - Each tRPC request runs its DB work through `withUserTx(userId, fn)`, which opens a transaction and runs `SELECT set_config('app.current_user_id', $1, true)` (transaction-local, so pooled connections can't leak it).
   - Roles: `app_migrator` (owns tables, runs migrations), `app_user` (runtime, subject to RLS), `app_system` (`BYPASSRLS`, used **only** by the webhooks module and jobs before a tenant is resolved, and by account deletion).
   - Corsair's `corsair_*` tables are **not** under RLS (Corsair's pool doesn't set our variable, and Corsair scopes by `tenant_id` itself). Corsair connects as `app_system`-like role `app_corsair` limited to `corsair_*` tables (GRANTs only on those).
4. **Corsair:** `withTenant(userId)` enforced at the type level by `multiTenancy: true`.
5. **Tests:** for every router, user A attempts to read/update/delete user B's IDs → `NOT_FOUND`, and a raw query as `app_user` with A's setting returns zero B rows.

Account deletion (`UserService.deleteAccount`): `app_system` transaction → delete `corsair_permissions/events/entities/accounts` for `tenant_id = userId` (no FK, so explicit) → `DELETE FROM users` (cascades everything else) → Clerk `users.deleteUser(clerkId)` after commit. `user.deleted` webhook is idempotent (no-op if already gone). Tested.

## 14. Security
See `/docs/SECURITY.md`.

## 14a. Dashboard data flow

```mermaid
sequenceDiagram
  participant SPA as /app (dashboard)
  participant API as dashboard.summary
  participant DS as DashboardService
  participant G as GmailService
  participant C as CalendarService
  participant DB as Postgres
  SPA->>API: dashboard.summary()
  API->>DS: summary(userId)
  DS->>DB: user_settings.timezone, users.first_name, users.last_seen_at
  DS->>DS: local hour -> greeting period (morning/afternoon/evening/night)
  DS->>DB: quote = active quotes ordered by id, index = hash(userId + localDate) mod count
  par
    DS->>G: missedSince(userId, last_seen_at), latestUnread(userId, 5)
    DS->>C: startedSince(userId, last_seen_at), upcoming(userId, 24h)
  end
  DS-->>SPA: { greeting, firstName, localTime, quote, missed[], incoming[], upcoming[], stats }
  SPA->>API: user.touch() on leave/visibility-hidden (updates last_seen_at)
```

- `dashboard.overview({ q })` powers the `⌘J` palette: same three groups, filtered server-side with FTS; results ≤ 30.
- `last_seen_at` is updated when the tab is hidden/closed (`visibilitychange` + `sendBeacon`-style tRPC call) and at most once a minute while active, so "missed" means "while you were away".
- Greeting strings are UI copy (translatable), not data; the quote and every number are data from the API.
- **As built (T1.28b):** `packages/services/dashboard` (`DashboardService.summary(userId, now)`; quote index = FNV-1a(`userId:localDate`) mod active count; AI actions = `history_log` rows with `source = 'ai'` in the last 7 days; `mailPart()` / `calendarPart()` return "not connected" until Phases 3–4 fill them) → `dashboard.summary` (GET `/api/dashboard/summary`). Web: `components/dashboard/*`, `hooks/api/dashboard.ts` (refetch every 5 min), `hooks/use-presence.ts` (touch on hidden/pagehide + every 60 s while visible), `hooks/use-time-zone-sync.ts` (`user.syncTimeZone` once per page load; refetch all if it changed). Types come from `RouterOutputs` (`lib/dashboard-types.ts`); the web app never imports `@repo/services`.
- **As built (Phase 7, D100):** every undoable entry stores its inverse in `undo_payload` (`undoPlanSchema`). `HistoryUndoService.undo` claims the row (`undone_at`, so it runs once), runs the inverse through Gmail / Calendar / Settings (which record their own entries) and releases the claim if that fails. Offered for 30 days, for entries done by you or the assistant (not the system). Event edits and deletions keep their toast Undo only. The page reads `history.list` (kind, who, local dates, cursor) and `history.stats` (per local day and kind, 7/30/90 days).
- **Activity (2026-12-08):** `summary.activity = { weekStartsOn, days: [{ date, you, assistant }] }`. Counts of `history_log` rows per **local** day (`to_char(created_at AT TIME ZONE <user zone>, 'YYYY-MM-DD')`) by source (`user` → you, `ai` → assistant; `system` ignored), grouped by position. Range from `activityRange(today, weekStartsOn)`: the earliest of week start, month start and today − 13 to the later of week end and month end (covers this week, this month and the two 7-day windows for "vs last week"); every date is present, zero-filled. `weekStartsOn` comes from `user_settings` (default Monday). Web: `lib/activity.ts` (`daysForView`, `lastTwoWeeks`, `changeLabel`) picks the view; the server does no view logic.

## 14b. Billing flow (Razorpay Subscriptions)

```mermaid
sequenceDiagram
  participant U as User
  participant SPA as /app/settings/billing
  participant API as billing.createSubscription
  participant RZ as Razorpay
  participant WH as POST /webhooks/razorpay
  participant DB as Postgres
  U->>SPA: Upgrade to Pro
  SPA->>API: createSubscription()
  API->>DB: plan_limits(pro).razorpay_plan_id
  API->>RZ: subscriptions.create(plan_id, notes:{userId})
  API-->>SPA: subscription_id + NEXT_PUBLIC key id
  SPA->>RZ: Razorpay Checkout (UPI / card / netbanking)
  RZ-->>SPA: handler(payment_id, subscription_id, signature)
  SPA->>API: billing.verifyCheckout(...) (HMAC check -> "pending activation" UI)
  RZ->>WH: subscription.activated / subscription.charged / payment.captured (signed)
  WH->>WH: verify X-Razorpay-Signature (HMAC-SHA256 of raw body), idempotency (webhook_events)
  WH->>DB: tx: subscriptions upsert, payments insert, users.plan='pro', history_log
  WH-->>SPA: realtime 'billing.changed' -> plan badge updates
```

- **As built (Phase 7, D102):** `billing.startCheckout` creates the subscription (`plan_id` = `RAZORPAY_PRO_PLAN_ID`, 120 monthly charges, notes `{ app: "onedesk" }` only) and stores a `subscriptions` row (`created`); the web loads `checkout.js`, and `billing.confirmCheckout` checks the signature against OUR stored id and returns "activating"; the page polls `billing.overview` every 3 s (up to 2 min) until the plan shows Pro. `WebhooksService.handleRazorpay` verifies the raw body, claims `x-razorpay-event-id` (or a body hash), and passes `subscription.*` events to `BillingService.applyWebhook` (app_system): status and period end, the payment from `subscription.charged`, then `users.plan` (Pro while active; Free once no subscription is active or pending) with a `plan_changed` History entry. Cancel is at the end of the paid month. Account deletion cancels live subscriptions at once first (D104). No realtime yet: the plan badge updates on the next fetch (Phase 8).
- Plan changes **only** from verified webhooks (`subscription.activated`, `.charged`, `.halted`, `.cancelled`, `.completed`); `verifyCheckout` only shows an optimistic "activating…" state.
- Downgrade on `halted` / `cancelled` at period end → `users.plan='free'`; BYO Gemini/Claude keys are kept but disabled until Pro returns.
- Usage limits: `BillingService.consume(userId, metric)` increments `ai_usage` in the same transaction as the AI call record; over limit → `RateLimitedError` with a friendly "You've reached today's AI limit" message.
- Prices and limits live in `plan_limits` (seeded), never in code. Currency INR by default.

## 14c. Starter audit (verified from the real `trpc-monorepo`; corrected 2026-12-07)

| Finding | Action | Status |
|---|---|---|
| API is CommonJS, built by tsup; port 8000; `NODE_ENV` enum `development`, `prod` in api and logger | Keep CJS; enum → `development`, `test`, `production` in both (T1.4) | Todo |
| tsup `noExternal: ["@teachyst"]` (wrong scope): `@repo/*` stays external, so `node dist/index.js` can't run | `noExternal: [/^@repo\//]` (T1.1) | Todo |
| Strings to rename: "Streamyst" (api `server.ts` ×3, web `layout.tsx`, `page.tsx`), "Stream in Style", "Media Forwarding". No "Chai Forms" string exists | Rename to OneDesk (T1.1) | Todo |
| `models/user.ts` defines `usersTable` (`full_name`, `email_verified`, non-tz timestamps), `schema.ts` re-exports it, `services/env.ts` defines the Google OAuth vars. Rev 2 said the starter didn't typecheck; it **does** (verified) | Google OAuth path removed (T1.2); new users model + baseline migration (T1.12) | Todo |
| `auth` router **is** registered in `server/index.ts` (Rev 2 said it wasn't); `server/services/index.ts` instantiates `UserService` | Rewrite `auth` with Clerk procedures (T1.2, T1.22) | Todo |
| `hooks/api/health.ts` is in the brief's tree but missing | Create it following the hook pattern (T1.28) | Todo |
| `trpc/create-client.ts` uses `credentials: "include"` | Bearer header, no credentials (T1.25) | Todo |
| Classic `@trpc/react-query` | `@trpc/tanstack-react-query` (`createTRPCContext`: `TRPCProvider`, `useTRPC`) | **Done** (T1.5) |
| `resizable.tsx` used v3 names with react-resizable-panels 4 | `Group` / `Separator`; vertical styles keyed on the separator's `aria-orientation` | **Done** (T1.5) |
| Recharts 2.15.4 | Recharts 3.11.3; `chart.tsx` tooltip/legend types migrated | **Done** (T1.5) |
| `apps/api` lint script had no ESLint config or dependency | `apps/api/eslint.config.mjs` reusing `@repo/eslint-config/base` | **Done** (T1.5) |
| Sidebar skeleton used `Math.random()` during render (hydration mismatch); carousel never unsubscribed `reInit` | Fixed while resolving eslint-plugin-react-hooks 7 findings | **Done** (T1.5) |
| `setup.sh` copies a missing `.env.example`; hard-links `.env` with `link` | `.env.example`; `ln -s` with absolute path; docker + migrate + seed (T1.3) | Todo |
| `docker-compose.yml` uses `postgres:15` | `pgvector/pgvector:pg17` + roles init script (T1.11) | Todo |
| `<html className="dark">` hard-coded while ThemeProvider `defaultTheme="light"` | `system` default, no hard-coded class (T1.8) | Todo |
| QueryClient `staleTime: Infinity` | Per-query defaults (T1.30) | Todo |
| Prettier `tabWidth: 2`, `printWidth: 100`, double quotes, semicolons, `trailingComma: "all"`, `arrowParens: "always"` (Rev 2 said tabWidth 4: wrong) | Keep; never reformat untouched files (shadcn files have no semicolons and stay that way) | — |
| Root `packageManager: pnpm@9.0.0` (Rev 2 said 12.3.4: wrong), `engines.node >=18` | `pnpm@12.26.0`, `engines.node >=26.0.0` | **Done** (T1.5) |
| Binary assets (`app/favicon.ico`, `app/fonts/Geist*.woff`) were not in the shared dump | Copy from the original repo; Geist is replaced by Manrope in T1.6 | Blocked (user copies files) |

## 15. Deployment

- `docker-compose.yml`: `pgvector/pgvector:pg17` (pgvector ≥ 0.8), healthcheck, volume, init script creating roles.
- API: **Node 26 LTS** ("Lithium"; 26.14.0 is the current LTS release on 2026-12-07; pnpm 12.26.0), built with tsup as one bundle (`noExternal: [/^@repo\//, /.*/]`: workspace packages and their dependencies, because pnpm's isolated layout can't resolve them from `dist`; native optional modules stay external), `NODE_ENV` ∈ development|test|production. Graceful shutdown: stop accepting, drain HTTP, stop pg-boss, `pool.end()`.
- Web: Next.js build (any Node host or Vercel). `NEXT_PUBLIC_*` only for publishable values.
- Migrations: `pnpm db:migrate` in release step; `pnpm db:check` in CI.
- CI (`.github/workflows/ci.yml`, every push to `main` and every pull request): RULES/CLAUDE mirror check, `format:check`, typecheck, lint, `db:check`, test (with a `pgvector/pgvector:pg17` service container), build (placeholder Clerk values, a canary secret key), then a scan of `apps/web/.next/static` for secret values (D73). Nothing deploys from CI.
- Production must set Corsair Hub **production** keys (`ck_prod_…`) and the production delivery URL in the Hub dashboard.
- Google OAuth verification (restricted Gmail scopes) needed before public launch.

## 16. Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `NODE_ENV` | api, web, logger | development / test / production |
| `WEB_URL` | api | CORS allow-origin + Clerk `authorizedParties` + connect `returnTo` allowlist |
| `MOBILE_DEEP_LINK_SCHEME` | api | optional; future mobile `returnTo` allowlist (§17) |
| `BASE_URL` | api | existing starter var; public API base for OpenAPI |
| `API_URL` / `NEXT_PUBLIC_API_URL` | web | tRPC endpoint |
| `PORT` | api | default 8000 (starter default) |
| `JOBS_ENABLED` | api | `true` (default) runs the background-job worker (pg-boss) inside the API; `false` for a second API instance or a quick test run |
| `TRUST_PROXY` | api | Express `trust proxy` hop count (0 = direct; 1 behind one load balancer) |
| `DATABASE_URL` | database, api | runtime role `app_user` |
| `DATABASE_SYSTEM_URL` | api | `app_system` (webhooks, jobs, account deletion) |
| `DATABASE_MIGRATION_URL` | database | `app_migrator` for drizzle-kit |
| `CORSAIR_DATABASE_URL` | api | `app_corsair` role for Corsair's pool |
| `DB_POOL_MAX`, `DB_IDLE_TIMEOUT_MS`, `DB_STATEMENT_TIMEOUT_MS`, `DB_CONNECTION_TIMEOUT_MS` | database | pool tuning (defaults 10 / 30 s / 15 s / 5 s) |
| `DATABASE_ADMIN_URL` | database (dev/CI) | superuser URL for `db:init` (roles + extensions); not used at runtime |
| `TEST_DATABASE_ADMIN_URL` | tests | superuser URL to the `postgres` database; tests create `onedesk_test_<package>` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | web | Clerk |
| `CLERK_SECRET_KEY` | web, api | Clerk backend API |
| `CLERK_JWT_KEY` | api | PEM public key for networkless verification |
| `CLERK_ISSUER` | api | expected `iss` |
| `CLERK_JWT_AUDIENCE` | api | optional `aud` check |
| `CLERK_WEBHOOK_SIGNING_SECRET` | api | Svix secret |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` / `_SIGN_UP_URL` | web | `/sign-in`, `/sign-up` |
| `CORSAIR_KEK` | api | Corsair's key-encryption key |
| `CORSAIR_API_KEY` | api | Hub project key (`ck_dev_…` / `ck_prod_…`) |
| `CORSAIR_SIGNING_SECRET` | api | Hub delivery signature |
| `GOOGLE_PUBSUB_TOPIC` | api | Gmail watch topic (`projects/…/topics/…`) |
| `AI_APP_PROVIDER` | api | `gemini` (default) or `openai`: whose key the app uses for Pro (D120) |
| `GEMINI_API_KEY` | api | app key when the provider is `gemini`, used for Pro only (optional; without it Pro needs an own key too). From a billing-enabled Google Cloud project |
| `OPENAI_API_KEY` | api | app key when the provider is `openai` |
| `AI_MODEL_DEFAULT` | api | optional; default `gemini-3.5-flash-lite` (Gemini) or `gpt-6-luna` (OpenAI); must match the provider |
| `AI_EMBEDDING_MODEL` | api | `text-embedding-3-small` |
| `AI_MAX_FOLLOWUPS` | api | 2 or 3 (CHECK caps at 3) |
| `ENCRYPTION_KEY` | api (services) | base64 32-byte AES-256-GCM key (current); `openssl rand -base64 32` |
| `ENCRYPTION_KEY_VERSION` | api | integer version of the current key |
| `ENCRYPTION_KEYS_PREVIOUS` | api | `version:base64,…` for decrypt-only during rotation |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | api | Razorpay server SDK (test keys `rzp_test_…` in dev) |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | web | Checkout (publishable key id only) |
| `RAZORPAY_WEBHOOK_SECRET` | api | verifies `X-Razorpay-Signature` |
| `SCALAR_DOCS_ENABLED` | api | `true` in dev; default `false` in production |
| `NGROK_URL` | api (dev) | public tunnel URL for webhooks |
| `NGROK_AUTHTOKEN` | dev | ngrok CLI |
| `RATE_LIMIT_*` | api | per-group limits (SECURITY §7): `AI_PER_MIN`, `AI_PER_DAY`, `AI_CLASSIFY_PER_MIN`, `SEARCH_PER_MIN`, `SEND_PER_MIN`, `SENSITIVE_PER_MIN`, `WEBHOOK_PER_MIN`, `DEFAULT_PER_MIN`, plus `IP_PER_MIN` (per-IP safety net in front of /trpc and /api, default 1000) |
| `LOGGER_LEVEL` | logger | existing starter name (`error` / `debug` / `info`); Rev 2 wrote `LOG_LEVEL` |

Removed with the custom Google OAuth path (T1.2): `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`.

## 17. Cross-platform readiness (mobile app later)

The web app ships first; a mobile app (likely React Native / Expo) comes later and must reuse the backend and shared logic without rewrites.

1. **Business logic only in `packages/services`.** Contracts (zod schemas in `packages/services/*/model.ts`, router types from `@repo/trpc/client`) are platform-agnostic: nothing a client imports may use `next/*`, `react-dom`, `window` / `document` / `localStorage` or Node-only APIs. Server-only code stays in services and clients.
2. **Bearer-token auth only** (Clerk session JWT in `Authorization`), no cookies to the API. Clerk's Expo SDK has the same `getToken()`.
3. **Two equal API surfaces:** tRPC (web and a future RN client) and REST via trpc-to-openapi at `/api`. Every procedure has `.meta({ openapi })` and a zod `.output()`, except three on purpose, locked by a test (T9.8): `ai.sendStream` (streams; `ai.send` is the REST version), `realtime.events` (SSE), `search.query` (nested filters; tracked).
4. **Configurable connect redirects:** `integrations.createConnectLink` takes a `returnTo` that must match an allowlist (`WEB_URL` origins + optional `MOBILE_DEEP_LINK_SCHEME`). No hard-coded web URL inside services. With Corsair 0.2's project-wide redirect this goes through the web page `/app/integrations/return` and `integrations.finishConnect` (§5, D75); a mobile app would get its deep link from the same call.
5. **Realtime uses a standard protocol:** SSE via tRPC subscriptions (RN uses an EventSource polyfill), token in `connectionParams`. Payloads are only `{ topic }` to the client and `{ u, t }` in NOTIFY.
6. **Design tokens as data:** palette, type scale and spacing are tables in DESIGN.md and CSS variables, so a mobile theme can mirror them.
7. **No UI-only rules:** plan gating, follow-up limits, confirmation tokens and usage caps are enforced server-side.
8. **Server-authoritative time:** the user's IANA time zone lives in `user_settings.timezone`.
9. **No `apps/mobile` yet** (a new top-level app needs approval). Mobile-readiness checks were done in the Phase 9 review: SECURITY §13–14.
