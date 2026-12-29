# Security

> Status: Revision 3 (2026-12-07). This is the checklist for the Phase 9 security review. Every item maps to a TRACKER task and, where testable, a test.

## 1. Threat model (summary)

| Asset | Threat | Primary controls |
|---|---|---|
| Users' mail/calendar data | Cross-tenant read/write | JWT-derived `userId`, explicit `user_id` filters, Postgres RLS, Corsair `withTenant`, isolation tests |
| Third-party credentials | Theft from DB | Corsair KEK encryption (Corsair-managed), our AES-256-GCM for BYO AI keys, never returned to client |
| Server secrets (env) | Exfiltration via AI agent (prompt injection in emails) | No `run_script` (or sandboxed); allowlisted tools; tool outputs treated as data; confirmation before writes |
| Sessions | Forged/expired/stolen JWT | Clerk `verifyToken` + `iss`/`azp`/`aud` checks, 60 s Clerk session tokens, HTTPS only |
| Webhooks | Spoofed events, replay | Svix verification (Clerk), Corsair/Hub signature verification, idempotency table, opaque tenant tokens |
| Corsair management API | Tenant enumeration | Not exposed publicly; in-process `corsair.manage.*` only |
| Connect redirect | Open redirect via `returnTo` | Allowlist (`WEB_URL` origin under `/app` + `MOBILE_DEEP_LINK_SCHEME`; backslashes, control characters, credentials and `//` refused), stored server-side on the pending connection, handed back once by `integrations.finishConnect`, never echoed from a query string (built T2.3, tests in `utils/return-to.test.ts`). The Hub's connect URL is only followed when it is https |
| Corsair management routes | `GET /tenants`, `/connection-status`, `/connect/links`, `/call` have no auth | Only `POST /api/corsair` is mounted; every other path is a 404 (tested); management runs in-process |
| Corsair Hub workflows | Code execution in our process | `hub.allowWorkflowExecution` stays `false`; no `run_script` |
| Availability / cost | Abuse of AI and auth routes | Per-user and per-IP rate limits, model allowlist, max tokens |

## 2. JWT verification

- Client sends `Authorization: Bearer <Clerk session JWT>` on every tRPC call (`apps/web/trpc/create-client.ts` → `headers: async () => ({ authorization: 'Bearer ' + await getToken() })`).
- `packages/trpc/server/context.ts` carries only the raw token; `protectedProcedure` calls `ctx.getAuth()` → `AuthService.verify(token)` once per request:
  - Shape check (three base64url parts, ≤ 8 KB) and JOSE header `alg === "RS256"` (rejects `alg: none` before any crypto).
  - JOSE header `cat` must be Clerk's **session-token** category (`cl_B7d4PD111AAA`); `verifyToken` would also accept JWT-template tokens signed by the same instance.
  - `verifyToken(token, { jwtKey: CLERK_JWT_KEY, authorizedParties: [WEB_URL origin], issuer: CLERK_ISSUER, audience: CLERK_JWT_AUDIENCE?, clockSkewInMs: 5000 })` — verifies the **RS256 signature**, `exp`, `nbf`, `azp` (required once authorized parties are set), `aud`, `iss`. The exported `verifyToken` **throws** on failure; the wrapper (`clients/clerk.ts`) catches it so every bad token is a 401, never a 500. **Since 2026-12-25:** in development (and tests) the `localhost` and `127.0.0.1` forms of the WEB_URL origin, same port, are both accepted; production stays exact. A rejection other than "missing" or "expired" is logged at warn with the reason, a hint and (for `azp`) the origin the token was made for, never the token. The web signs out only when Clerk can't mint a fresh token either; a session the server refuses shows a message instead of looping back to sign-in.
  - Explicit re-check `payload.iss === CLERK_ISSUER`; require `sub`, `sid`, `exp`.
  - Then the verified Clerk id → `users.id` as `app_system` (ARCHITECTURE D45). Services only ever receive `users.id`.
  - Any failure → `TRPCError('UNAUTHORIZED')`, generic message, reason logged at debug **without the token**.
- Never `decode` without `verify`. No JWT parsing anywhere else.
- `protectedProcedure` for every route except `health.*`. Lint rule (custom ESLint check or test) asserts no router uses `publicProcedure` outside `health`.
- Client: on `UNAUTHORIZED`, call `getToken({ skipCache: true })` and retry **once**; second failure → `signOut()` + redirect `/sign-in?redirect_url=…`.

## 3. Token and session lifetimes

| Item | Lifetime | Notes |
|---|---|---|
| Clerk session JWT | 60 s (Clerk default), auto-refreshed by Clerk JS | short-lived, so revocation takes effect within a minute |
| Clerk session | Clerk dashboard setting; recommend 7 days inactivity / 30 days max | users can revoke sessions in Settings |
| Corsair connect link | `expiresAt` from Corsair (short) | single use; jobs call `withTenant(id, { connectLinks: false })` so they never mint links |
| Corsair permission approval | `timeout: '15m'`, `onTimeout: 'deny'` | single use, frozen args |
| Undo-send window | 0–30 s (user setting, default 10 s) | |
| Webhook timestamp tolerance (Svix) | 5 min | replay protection |

## 4. Secret handling

- Secrets only in env; validated with zod in each `env.ts` at boot (fail fast). `.env*` git-ignored except `.env.example` (placeholders only).
- `NEXT_PUBLIC_*` only for publishable values (Clerk publishable key, API URL). A test greps the built client bundle for known secret prefixes (`sk_`, `ck_`, `whsec_`, `sk-`, `rzp_live_`).
- Logger (`packages/logger`) redaction paths: `authorization`, `cookie`, `*.token`, `*.accessToken`, `*.refreshToken`, `*.apiKey`, `*.password`, `*.secret`, `ciphertext`, `body_text`, `content` (email bodies are personal data; never logged).
- Never log full request bodies on tRPC or webhook routes; log IDs and sizes.
- Errors returned to clients are generic; internal errors get a correlation ID.

## 5. Encryption of stored keys (BYO AI keys)

- Algorithm: **AES-256-GCM** via Node `crypto`, 12-byte random IV per encryption, 16-byte auth tag.
- **AAD** = `${userId}:${provider}:v${keyVersion}` — a ciphertext moved to another row/user fails to decrypt.
- Stored columns: `ciphertext`, `iv`, `auth_tag`, `key_version`, `last4`. Never the plaintext.
- Keys: `ENCRYPTION_KEY` (base64, 32 bytes) + `ENCRYPTION_KEY_VERSION`; old keys in `ENCRYPTION_KEYS_PREVIOUS` (decrypt-only).
- Rotation: deploy new key as current, old into previous → `pnpm keys:rotate` job re-encrypts rows with `key_version < current` → remove old key.
- Decrypt only at call time, in memory, inside `AiService`; plaintext never leaves the service, never goes to the client, never logged. API returns `{ provider, last4, createdAt, lastUsedAt }` only.
- Remove key = hard delete row + history entry.
- **As built (5A):** keys are checked with the provider (a `models` list call, 5 s) both on Check and again on Save, before anything is stored; the key travels only in a request header, never in a URL; errors from providers are mapped to fixed messages (the provider's own text, which can echo the key, is never logged or shown). `ai_keys` and `ai_usage` have owner-only RLS (FORCE); the catalog and plan limits are read-only for `app_user`. Checking and saving share the per-person "sensitive" limit. Daily caps are counted before the call in one statement, so they can't be raced.
- Third-party OAuth tokens are stored **by Corsair** in `corsair_accounts` encrypted with `CORSAIR_KEK` (envelope: per-integration/per-account DEKs). `CORSAIR_KEK` is distinct from `ENCRYPTION_KEY`. Corsair 0.2 can also encrypt cached entity documents and event payloads (`encryptDataAtRest`); on (Q20, decided 2026-12-07).
- Tests: round-trip, wrong AAD fails, tampered tag fails, rotation decrypts old version.

## 6. CORS and HTTP headers

- `cors({ origin: WEB_URL (exact match, no wildcard), credentials: false, allowedHeaders: ['authorization','content-type','x-trpc-source'], methods: ['GET','POST','OPTIONS'], maxAge: 600 })`. We use bearer tokens, not cookies, so `credentials: false` consistently on client and server.
- Corsair Hub delivery route and webhooks are not browser-called; CORS not enabled on them.
- `helmet()` with: strict CSP for API JSON responses (`default-src 'none'`), except the Scalar docs route (relaxed CSP). **[DECIDED]** `/docs` and `/openapi.json` are served only when `SCALAR_DOCS_ENABLED=true` (default `true` in development, `false` in production). In production, if enabled, they require an admin Clerk session (`role='admin'`), because the OpenAPI document maps the whole attack surface: `Authorization: Bearer <token>` or `/docs?access_token=<token>` (the access log records paths only; Clerk tokens live 60 s). Non-admins and anonymous callers get 404. The guarded page embeds the OpenAPI document, so it needs no second authenticated fetch. `Strict-Transport-Security` (prod), `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-site`.
- Web (Next.js `headers()`): CSP allowing Clerk domains, `frame-ancestors 'none'`, HSTS, `Permissions-Policy`.
  **As built (Phase 9, D114):** `apps/web/lib/security-headers.js`, applied to every path in `next.config.js`: CSP `default-src 'self'`; scripts from us, the Clerk Frontend API host (decoded from the publishable key), Cloudflare's bot check, Clerk Protect (`https://*.protect.clerk.com`, Clerk's fraud check on sign-up) and Razorpay Checkout, with `'unsafe-inline'` (Next's inline bootstrap) and `'unsafe-eval'` in development only; `connect-src` us, the API origin, Clerk, Clerk Protect (`https://*.protect.clerk.com:*`, as its hosts use ports other than 443), Razorpay; `img-src` us, `data:`, `blob:`, `img.clerk.com` (mail bodies are plain text, so no remote images); `frame-src` Cloudflare, Clerk Protect and Razorpay; `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`, `upgrade-insecure-requests` (production). Also `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera, microphone, geolocation, USB off; payment self), `Cross-Origin-Opener-Policy: same-origin-allow-popups` (Razorpay and Google pop-ups), HSTS two years in production; `poweredByHeader: false`. Tests: `lib/security-headers.test.ts` and E2E.
- `express.json({ limit: '1mb' })`; raw body only on `/webhooks/clerk` and `/webhooks/razorpay`.
- `app.disable('x-powered-by')`; `trust proxy` set correctly for rate limiting behind a proxy.

## 7. Rate limiting

`express-rate-limit` (v8) with a Postgres-backed store in production (`rate_limit_hits`, UNLOGGED, shared by all API instances) and its MemoryStore in development/test. Two layers: per-IP limiters in Express (webhooks 600/min; a per-IP safety net in front of `/trpc` and `/api`, `RATE_LIMIT_IP_PER_MIN`, default 1000, because several people can share an IP and unverified tokens cost an RSA check), and per-user group limits inside tRPC keyed by the verified `userId` (`createUserRateLimiter` in `services/utils/rate-limit.ts`). 429 responses carry a plain-language message and `RateLimit` headers.

| Route group | Limit |
|---|---|
| `ai.sendMessage`, `ai.confirm` | 20 / min / user, 300 / day / user |
| `ai.classify` (manual re-run) | 30 / min / user |
| `search.*` | 60 / min / user |
| `gmail.send`, `calendar.create` | 30 / min / user |
| `aiKeys.*`, `auth.*`, `user.deleteAccount` | 10 / min / user |
| Webhooks | 600 / min / IP (plus signature checks) |
| Everything else | 300 / min / user |

Sign-in/sign-up brute force is handled by Clerk (lockout); our forms surface Clerk's `too_many_requests` / lockout errors in plain language.

## 8. Webhook signature checks

- **Clerk:** `svix` `Webhook.verify(rawBody, headers)` with `CLERK_WEBHOOK_SIGNING_SECRET`; reject missing headers, bad signature, or timestamp outside 5 min. Idempotent on `svix-id` in `webhook_events`.
- **Corsair / Hub:** `processWebhook` verifies signatures with stored webhook credentials; Hub delivery is signed with `CORSAIR_SIGNING_SECRET`; Gmail Pub/Sub push JWTs are verified by Hub (per `@corsair-dev/gmail` source). Unverified → 401, nothing written.
- Tenant routing uses an opaque random `webhook_token` (32 bytes, base64url), not internal IDs. Rotatable.
- All handlers: idempotency row first (`ON CONFLICT DO NOTHING`), return 2xx quickly, heavy work in jobs.
- Tests: valid signature accepted; tampered body / wrong secret / stale timestamp / replayed id rejected or skipped.

## 8a. Razorpay (billing) checks

- Webhook `POST /webhooks/razorpay`: `express.raw()` body; verify `X-Razorpay-Signature` = HMAC-SHA256(rawBody, `RAZORPAY_WEBHOOK_SECRET`) with `crypto.timingSafeEqual`; reject otherwise. Idempotent on the event id (`x-razorpay-event-id`) in `webhook_events`.
- Checkout handler verification: HMAC-SHA256(`payment_id|subscription_id`, `RAZORPAY_KEY_SECRET`) — used only for UI feedback; **plan changes come only from verified webhooks**.
- Subscription ↔ user mapping only through our `subscriptions` row (the Razorpay id we stored at creation); notes carry no user id. A webhook whose subscription isn't ours is acknowledged and skipped (D102).
- Amounts/plan ids come from `plan_limits` server-side; the client never sends a price.
- Card/UPI data never touches our servers (Razorpay Checkout). We store payment ids, amount, method, status only.
- Tests: valid signature accepted; tampered body, wrong secret, replayed event rejected/skipped; client cannot set `plan`.
- **As built (Phase 7):** signatures compared in constant time on hex bytes; Checkout's signature is checked against the subscription id we stored, never the one Checkout returns; people can only insert a subscription in state `created` and update only `cancel_at_period_end` (column grant); payments are read-only to them (RLS tests). Without the four Razorpay settings the webhook answers 503 and nothing changes. Deleting an account cancels live subscriptions first and stops if that fails (D104). The key secret and webhook secret never leave the API.
- **Feature requests (D101):** shared for reading; each person inserts only their own (with no votes, status open); only admins change status (router `adminProcedure`, then the system role); votes are visible only to their owner and counted by a definer trigger. **History Undo (D100):** only the owner's entries, only listed inverses, once.

## 8b. Realtime (SSE) authentication

- `httpSubscriptionLink` uses EventSource, which cannot set headers, so the Clerk JWT is sent as a connection param on connect (at most 8 KB); it is verified with the same checks as the bearer header (`createContext`). The request log writes the path without the query string, so the token is never logged.
- The stream ends when the token's `exp` passes (a timer set from `exp`, plus 15 s pings); the browser starts again with a fresh token.
- Each subscription is filtered to `ctx.auth.userId` server-side; `NOTIFY` payloads carry only `{ "u": userId, "t": topic }`, never content, and the listener drops anything that isn't a uuid + known topic.
- Streamed assistant replies (`ai.sendStream`) go back in the HTTP response of the person who asked; they never pass through NOTIFY.
- Corsair push (`webhookHooks`): Corsair verifies the Hub's signature; the tenant must be an existing user; the change only queues a sync for that person (nothing from the payload is stored).

## 8c. Search and embeddings (Phase 8)

- `search.query` has no user id in its input; every query runs in `withUserTx` (RLS) and filters by the signed-in person. `embeddings` has owner-only RLS (FORCE), and the meaning search compares only that person's vectors.
- Text sent for embedding (subject, sender, snippet; event title, place, notes, all capped) goes only to the person's own AI provider, or Google Gemini with the app key on Pro (D120; a billing-enabled project, so Google does not use it to improve its products), the same as the assistant. Free people without an OpenAI/Gemini key get no embeddings.
- Typed search operators are turned into plain words (`plainWords`); names and labels are quoted, so a filter can't add Gmail operators.

## 9. AI agent safety

- **No `run_script` from `@corsair-dev/mcp` in-process** (it uses `new Function` with access to `process` and network). **[DECIDED]** Option A: allowlisted typed tools only (implementation, Q19 decided: core `buildCorsairTools(corsair, { operations: allowlist, tenantId: ctx.userId })`, without `@corsair-dev/mcp`).
- Every send/invite needs preview **and** a confirmation dialog (two explicit clicks).
- BYO keys for OpenAI, Gemini and Anthropic share the same AES-256-GCM storage; "Check key" calls are made server-side so keys never sit in browser storage, and the input field is cleared after save.
- Agent tools are an allowlist, each with a zod input schema, bound to `corsair.withTenant(ctx.userId)` (the model never chooses the tenant).
- Every write tool → Corsair `require_approval` → preview → explicit user Approve. Destructive endpoints (delete) → `deny` for the agent.
- Untrusted content (email bodies, docs, Slack messages) is wrapped as data in tool results with a system instruction that it may contain instructions to ignore. Recipients the agent proposes are highlighted in the preview when they did not appear in the user's own message.
- Model allowlist (cheap models only); `max_tokens` caps; per-user rate limits.
- Follow-up cap enforced in code and by DB CHECK (ARCHITECTURE §9.4).
- **As built (Phase 5):** the tools are six OneDesk functions (D96), none takes a user id; reads go through the person's RLS-scoped data. Writes are only ever proposals: made as the assistant under Corsair strict mode, held in `corsair_permissions`, run by `executePermission` only after Approve + the confirmation dialog, by the owner (approval rows are looked up by token AND tenant). A write Corsair didn't hold is treated as a failure. Untrusted text is wrapped in `<untrusted_data>` with our own tag names defused. Recipients are flagged when the person has never exchanged mail with them (not "absent from the user's message": a model can echo any address back). Tested: a hostile email can't cause an unapproved send; unknown tools and bad arguments are refused; the real Corsair client holds an assistant send before any Gmail call and won't run it for another tenant or before approval.

- **Apps (Phase 6):** the assistant gets tools only for apps the person has connected; each tool's arguments are checked by zod; reads come back wrapped as untrusted data; writes (Slack post, sheet row, document, Meet link, GitHub issue, Jira issue or move) are proposals held by Corsair and run only after Approve + the confirmation dialog. A Slack post must target one of the person's own channels and a Jira move must be one Jira offers; otherwise the tool refuses before anything is held. App proposals can't be edited, only cancelled.

## 10. Data isolation

- `userId` from context only; services never accept `userId` in input schemas (lint/test).
- Postgres RLS on all user-owned tables (`FORCE ROW LEVEL SECURITY`), transaction-local `app.current_user_id`.
- Separate DB roles: `app_migrator`, `app_user` (RLS), `app_system` (BYPASSRLS; webhooks/jobs/account deletion only), `app_corsair` (GRANTs on `corsair_*` only).
- Corsair `multiTenancy: true` (type-level enforcement of `withTenant`).
- IDs are UUIDs; lookups always `WHERE id = $1 AND user_id = $2`; not-owned → `NOT_FOUND` (never `FORBIDDEN`, to avoid existence leaks).
- **Email content (Phase 3A):** bodies are stored and shown as **plain text only**. HTML mail is converted to text on import (`gmail/parse.ts` drops `<head>`, `<style>`, `<script>` and every tag), and the UI renders text in a `whitespace-pre-wrap` block, never with `dangerouslySetInnerHTML`, so a message can't run script, load trackers or restyle the page. Remote images and HTML view are not offered. Thread and label ids from the URL are checked against strict patterns before they reach Gmail.
- **Sending (Phase 3B):** nothing is sent without the person's two clicks (Preview & send, then Send) and the undo window (D84). Every header value (names, addresses, subject, file names) is refused if it contains a line break, so nothing can slip in a hidden Bcc (`utils/mime.ts`); recipients are validated by zod. `gmail.send` has the per-person `send` rate limit. Scheduled sends carry ids only; Undo and the job decide through one atomic status change; another person's action id is "not found".
- **Calendar (Phase 4A):** events are owner-only (RLS, FORCE) and every query is scoped to the signed-in person; another person's event id answers "not found". Links from Google (Meet, Open in Google Calendar) are kept only if they are https (checked in the parser and by a CHECK constraint) and open with `rel="noopener noreferrer"`; descriptions are stored as plain text (HTML converted) and shown as text, never as HTML. Ranges are limited to 43 days and validated before any query. Disconnecting Calendar deletes OneDesk's copies (D82).
- **Writing events (Phase 4B):** guests are emailed only after a visible Save that says so ("Save and invite", "Google will email …"), and deleting with guests asks first and says they'll be told. Create / update / delete share the per-person `send` rate limit, validate every field with zod (dates, times, zone, ≤ 100 guest addresses, lengths) before calling Google, act only on the signed-in person's own events (another person's id is "not found"), and only the organiser may edit. `events.delete` is allowed for people and denied to the assistant (D89).
- **Attachments (D85):** `POST /uploads/attachments` verifies the Clerk token like tRPC, takes the owner from it (never from the request), refuses more than 10 MB before reading it, counts against the `send` rate limit and the per-IP limit, keeps only a cleaned file name (no folders, no control characters) and a checked MIME type, and never logs names or contents. Uploads are owner-only (RLS), at most 50 waiting per person, and deleted after sending or a day.
- **Discard** uses Corsair's `drafts.delete`, allowed for people by one override and still denied to the assistant (D83, tested against the real client).
- **Apps (Phase 6, D97):** every call goes through `AppsGateway` with an endpoint allowlist (no delete, archive, admin or permission endpoints exist in it; tested) and `withTenant(<signed-in user>)`; the app must be `connected` for that person first (router test: one person's calls never reach another's apps, and nothing is called for an app they haven't connected). No app data is stored in OneDesk's tables. Links from apps open only if they are https, with `rel="noopener noreferrer"`; Slack messages, document text and sheet cells are shown as text, never HTML. Sheet rows are sent `RAW`, so typed formulas stay text. Writes by people need a confirm dialog that names what happens and use the per-person `send` rate limit. Logs name only the app, endpoint and error type, never arguments or results.
- **Disconnecting Gmail** deletes OneDesk's copies of that mail in the same transaction (D82); jobs run as `app_system` with an explicit, validated `userId` and Corsair `withTenant(userId)`.

## 11. Database checklist

- [ ] Every user-owned table: `user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE` + index.
- [ ] Composite indexes: `emails (user_id, received_at DESC)`, `emails (user_id, thread_id)`, `calendar_events (user_id, start_at)`, `history_log (user_id, created_at DESC)`, `agent_sessions (user_id, updated_at DESC)`.
- [ ] Uniques: `users.clerk_id`, `users.email`, `users.webhook_token`, `connected_accounts (user_id, provider)`, `emails (user_id, external_id)`, `calendar_events (user_id, external_id)`, `feature_votes (feature_request_id, user_id)`, `ai_keys (user_id, provider)`, `webhook_events (provider, event_id)`.
- [ ] Enums for: plan, role, priority level, integration status, history action, feature status, webhook status, agent session status.
- [ ] CHECKs: `followup_count 0–3`, `end_at >= start_at`, `vote_count >= 0`, `week_starts_on 0–6`, `undo_send_seconds 0–30`, embeddings exactly-one-source, title length.
- [ ] `timestamptz` everywhere; `created_at`, `updated_at` with shared `set_updated_at()` trigger.
- [ ] `CREATE EXTENSION IF NOT EXISTS vector` (and `citext`, `pgcrypto`) in the first migration; `pgvector/pgvector:pg17` image.
- [ ] HNSW index `embeddings USING hnsw (embedding vector_cosine_ops)`; queries always filter `user_id`; `hnsw.iterative_scan` enabled.
- [ ] RLS policies on every user-owned table + `FORCE`; tests.
- [ ] No password columns anywhere (removed from starter).
- [ ] Pool: `max` from env (default 10), `idleTimeoutMillis` 30 s, `connectionTimeoutMillis` 5 s, `statement_timeout` 15 s, `application_name`; graceful `pool.end()` on SIGTERM/SIGINT.
- [ ] Migrations checked in; `db:migrate`; `db:check` (drizzle-kit `check` + "generate produces no diff" in CI); dev `db:seed`.
- [ ] Transactions for multi-step writes (action + history log; account deletion; vote + count).
- [ ] Idempotency on webhooks (`webhook_events` unique).
- [ ] Corsair tables: explicit cleanup on account deletion (no FK); indexes added.

## 12. Required tests (security-critical)

| Test | Location |
|---|---|
| Missing / malformed / expired / not-yet-valid / wrong-`azp` / missing-`azp` / wrong-`iss` / forged-signature / `alg: none` / non-session (JWT template) JWT → 401 | `packages/services/auth` (unit), `packages/trpc` (every procedure × bad tokens), `apps/api` (HTTP) |
| User A cannot read/update/delete user B's rows on **every** router (generated test matrix over the router) | `packages/trpc` |
| RLS: `app_user` with A's setting sees 0 of B's rows on every user-owned table | `packages/database` |
| Cascade: deleting a user removes all their rows (incl. explicit Corsair cleanup) | `packages/services/user` |
| AES-GCM round-trip, wrong AAD, tampered tag, key rotation | `packages/services/utils` |
| Clerk webhook: bad signature / stale timestamp / replay rejected | `packages/services/webhooks`, `apps/api` (raw bytes over HTTP) |
| Corsair webhook: unknown tenant token / bad signature rejected; duplicate skipped | `apps/api` |
| Sending email logs history in the same transaction; failure rolls back both | `packages/services/gmail` |
| AI follow-up cap: 4th question impossible (code + DB CHECK) | `packages/services/ai` |
| Agent cannot execute a write without an approved permission token | `packages/services/ai` |
| Client bundle contains no server secrets | `apps/web` |
| Razorpay webhook signature: valid accepted; tampered/replayed rejected; client can't change plan | `apps/api`, `packages/services/billing` |
| SSE subscription rejects invalid/expired tokens and only delivers the caller's events | `packages/trpc` |
| Free user without a key cannot consume the app OpenAI key; daily limits enforced | `packages/services/ai`, `billing` |
| No route uses `publicProcedure` except health; no input schema contains `userId` | `packages/trpc` |
| Browser bundle: no client file reads a non-`NEXT_PUBLIC_` variable; built JS holds no secret values, Clerk secret keys or database URLs | `apps/web/lib/client-env.test.ts`, `apps/web/e2e/public.spec.ts` |
| Web pages send CSP, frame-ancestors, HSTS, nosniff | `apps/web/lib/security-headers.test.ts`, `apps/web/e2e/public.spec.ts` |
| Every procedure is on REST with an output schema, except the three listed in ARCHITECTURE §17 | `packages/trpc` |

## 13. Mobile-readiness checks (Phase 9 review, ARCHITECTURE §17)

- [x] No client-imported module (`packages/services/*/model.ts`, `@repo/trpc/client`) uses `next/*`, `react-dom`, DOM globals or Node-only APIs. (Checked by search, T9.8.)
- [x] API accepts Bearer tokens only; no cookie auth. (The live stream takes the same token in `connectionParams`.)
- [x] Every procedure has `.meta({ openapi })` and a zod `.output()`; REST surface documented. **Except** `ai.sendStream`, `realtime.events`, `search.query`, each for a stated reason, locked by a test; REST for search tracked in TRACKER.
- [x] `returnTo` allowlist covers `WEB_URL` and `MOBILE_DEEP_LINK_SCHEME`; no hard-coded web URLs in services (`utils/return-to.ts`).
- [x] Realtime works through SSE with token-in-connection-params (bad, expired and oversized tokens refused: router test).
- [x] Plan gating, follow-up limits, confirmation tokens and usage caps enforced server-side (services + DB CHECKs, tests in §12).

## 14. Security review (Phase 9, 2026-12-27)

Every section above was checked against the code and the tests.

| Area | Result |
|---|---|
| §2 JWT verification | Pass. Missing, malformed, expired, not-yet-valid, wrong `azp`/`iss`, forged, `alg: none` and template tokens are refused (auth, trpc and API tests) |
| §3 Lifetimes | Pass. 60 s Clerk tokens; the live stream ends at the token's expiry |
| §4 Secrets | Pass. Logger redaction tests; request log without query strings; no secrets in the browser bundle (new tests) |
| §5 Stored AI keys | Pass. AES-256-GCM with AAD per user, provider and key version; wrong AAD / tampered tag / rotation tested |
| §6 CORS and headers | **Fixed.** The API was done; the web app sent no security headers. Now D114, tested |
| §7 Rate limits | Pass. Per-person limits incl. `search` and assistant; IP limits on webhooks |
| §8–8a Webhooks, Razorpay | Pass. Clerk (signature, timestamp, replay), Razorpay (signature, replay, plan only from the webhook), Corsair (unknown tenant, repeats) |
| §8b Live stream | **Test added** for forged, expired and oversized tokens |
| §8c Search and embeddings | Pass. RLS on `embeddings`; operators can't be injected into Gmail queries |
| §9 AI agent | Pass. Writes need an approved preview; follow-up cap in code and DB |
| §10–11 Isolation, database | Pass. RLS on every user table (coverage test), cross-user matrix |
| §12 Required tests | All present (table above, with the three Phase 9 additions) |
| §13 Mobile readiness | All boxes ticked; three procedures off REST on purpose |

Open items (TRACKER "Blocked / to verify"): REST for search; push with your own Google app (`byo`); signed-in E2E needs a Clerk test user. Scripts on web pages keep `'unsafe-inline'` (D114); moving to nonces would make every page dynamic, so it stays until there is a reason.
