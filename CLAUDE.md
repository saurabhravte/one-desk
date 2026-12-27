# Project Rules (CLAUDE.md — mirror of RULES.md)

> Mirrored to `CLAUDE.md`. If you edit one, edit both (a CI check compares them, ignoring the title line).

## 0. Process (always)
1. Read `MEMORY.md` and the relevant part of `TRACKER.md` before starting a task.
2. **Ask before big architectural changes** (new dependency category, new top-level folder, new service boundary, auth/DB/security model changes, deviating from a doc).
3. Never drop or defer a requirement silently. If blocked, mark it **Blocked** in `TRACKER.md` with the reason and a proposed fallback, and tell the user.
4. **After every task: update `TRACKER.md` (status + notes) and `MEMORY.md` (decisions, gotchas, commands), then summarise what changed.**
5. Keep `docs/*` in sync with the code you change (schema → ARCHITECTURE §12, new env var → ARCHITECTURE §16 + `.env.example`, new shortcut → DESIGN §9).

## 1. Folder and module rules
- Do **not** rename, move or remove existing folders. Do **not** add top-level apps/packages. Ask first.
- Allowed additions:
  - Root: `/docs/*`, `MEMORY.md`, `RULES.md`, `TRACKER.md`, `CLAUDE.md`, `.env.example`, CI config (`.github/workflows/*`).
  - `apps/web`: `router/` (TanStack route tree), `components/<module>/`, `app` route groups, `hooks/api/<module>.ts`, `lib/*` (e.g. `lib/notify.ts`), `components/evilcharts/`, `components/shortcuts/`.
  - `apps/api`: `src/` subfolders for middleware, webhook endpoints, rate limiting, job bootstrap; app-level config files (e.g. `eslint.config.mjs`).
  - `packages/*`: module subfolders following the `user`/`health` pattern; `packages/services/utils/`; `packages/database/models/<module>.ts`, migrations, seed and init scripts.
- A module `<name>` has exactly: `packages/database/models/<name>.ts`, `packages/services/<name>/{model.ts,index.ts}`, optional `packages/services/clients/<vendor>.ts`, `packages/trpc/server/routes/<name>/route.ts`, `apps/web/hooks/api/<name>.ts`, `apps/web/components/<name>/*`, route in `apps/web/router/*` or `apps/web/app/*`.
- Modules talk only via service public methods. No importing another module's internals or tables directly (import from `@repo/database` schema is fine for joins **inside the owning module's service only**; cross-module data goes through the other service).
- Nothing in `packages/*` imports from `apps/*`.
- Vendor SDKs (`corsair`, `@corsair-dev/*`, `@clerk/backend`, `svix`, `openai`, `@google/genai`, `@anthropic-ai/sdk`, `razorpay`) are imported **only** in `packages/services/clients/*` (Svix only in `clients/clerk.ts`).
- `apps/api` contains env, server bootstrap, middleware, webhook HTTP endpoints, rate limiting, job bootstrap. No business logic.
- Shared helpers go in `packages/services/utils/`.
- Package scope is `@repo/*`.

## 2. Naming
- Files: `kebab-case.ts(x)`. React components: `PascalCase` exports. Hooks: `useX`. Services: `XService` classes. tRPC routers: `xRouter`, mounted as camelCase (`featureRequests`).
- DB: `snake_case` tables (plural) and columns; Drizzle TS fields `camelCase`. Enums `snake_case`.
- Env vars: `SCREAMING_SNAKE_CASE`; client-exposed only with `NEXT_PUBLIC_`.
- Routes: kebab-case URLs.

## 3. TypeScript
- TypeScript **6.0.x** (newest version the lint toolchain supports; TS 7 waits for `typescript-eslint`). `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `noImplicitOverride: true`, `noFallthroughCasesInSwitch: true`.
- No `any` (use `unknown` + zod). No non-null `!` except in tests. No `@ts-ignore`; `@ts-expect-error` with a reason only.
- zod schemas are the source of truth for inputs/outputs; infer types from them.
- TS 6 config: source-only internal packages use `moduleResolution: "bundler"` with `module: "CommonJS"`, explicit `types: ["node"]` (TS 6 no longer loads `@types/*` automatically) and no declaration emit; no `baseUrl` (deprecated).
- Every tRPC procedure has `.input()` and `.output()` zod schemas and `.meta({ openapi })` with a path from `generatePath`.

## 4. Error handling
- Services throw typed `AppError` subclasses (`NotFoundError`, `ValidationError`, `ConflictError`, `RateLimitedError`, `IntegrationNotConnectedError`, `ReconnectRequiredError`, `UpstreamError`). A single tRPC error formatter maps them to `TRPCError` codes and plain-language messages.
- Not-owned resource → `NOT_FOUND`.
- Corsair `AuthMissingError` / `ReconnectRequiredError` → set `connected_accounts.status='needs_reconnect'` and return a friendly "Reconnect Gmail" error.
- Never swallow errors; log with correlation ID; never leak stack traces or upstream messages to the client.
- UI: every query/mutation has loading (skeleton), empty and error states.

## 5. Security rules
- **Never log tokens, keys, passwords, email bodies or AI key plaintext.** Use the logger's redaction.
- **Encrypt secrets at rest** with `utils/crypto.ts` (AES-256-GCM + AAD). Never return secrets to the client.
- `userId` comes from `ctx`, never from input. Every query filters by `user_id`. DB access for user requests goes through `withUserTx`.
- `protectedProcedure` everywhere except `health`.
- Multi-step writes in a transaction (action + history log).
- Webhooks: verify signature → idempotency row → process.
- Never expose Corsair MCP `run_script` (decided Option A, ARCHITECTURE §9.3). Keep Corsair `hub.allowWorkflowExecution` off.
- Background jobs call `corsair.withTenant(id, { connectLinks: false })`.
- Redirect targets (`returnTo`) must match the allowlist (`WEB_URL` origins + `MOBILE_DEEP_LINK_SCHEME`).
- Any write the AI proposes needs explicit user approval.

## 6. Data and performance
- UI reads our Postgres projection, never third-party APIs, for lists.
- Set `staleTime`/`gcTime` per query (ARCHITECTURE §6). No `staleTime: Infinity` defaults.
- Optimistic updates with rollback for user actions; skeletons, never blocking spinners.
- Lists > 50 items are virtualised; APIs use cursor pagination (`utils/pagination.ts`).
- Avoid N+1: batch with `inArray`; add indexes with every new hot query.
- Vector queries always include `user_id` and the same embedding `model`.

## 6a. Cross-platform (mobile-ready; ARCHITECTURE §17)
- All business logic in `packages/services`. Anything a client imports (`packages/services/*/model.ts`, `@repo/trpc/client`) is platform-agnostic: no `next/*`, `react-dom`, DOM globals, `localStorage` or Node-only APIs.
- Bearer-token auth only; no cookies to the API.
- Every procedure is usable through both tRPC and REST (`.meta({ openapi })` + zod `.output()`).
- No hard-coded web URLs in services; redirects use the `returnTo` allowlist.
- Realtime via SSE (tRPC subscriptions); payloads carry only `{ userId, type }`.
- Plan gating, follow-up limits, confirmation tokens and usage caps are enforced server-side, never only in the UI.
- Time is server-authoritative; the user's IANA zone lives in `user_settings.timezone`.
- Do not create `apps/mobile` without approval.

## 7. UI rules
- Iconoir only (`iconoir-react`); no `lucide-react`. Stroke 1.6, sizes 16/20/24/32.
- Manrope weights per DESIGN §3. Palette tokens only (DESIGN §2); no hard-coded colours (lint: no hex/rgb in TSX except `globals.css`).
- shadcn components first (`sidebar`, `sheet`, `empty`, `skeleton`, `command`, `kbd`, `input-otp`, `alert-dialog`, …). Only components in use are kept in `components/ui`; add another with `pnpm --filter web dlx shadcn@latest add <name>` when a screen needs it (`drawer`, `field` and other unused ones were removed 2026-12-27).
- Notifications use `react-hot-toast` only, through `lib/notify.ts`. Do not import `sonner`.
- **No hard-coded data in UI.** Every number, list, name, quote, plan price, limit and provider detail comes from the API. UI copy (labels, greetings, help text) lives in components or a copy file, never mock data.
- Forms: react-hook-form + zod resolver, shadcn `form`/`field`.
- Plain-language copy (DESIGN §11). Confirmation before sending anything; Undo for destructive actions.
- Every interactive element keyboard-accessible with visible focus; icon buttons have `aria-label`.
- Animations via `motion`, respect `prefers-reduced-motion`.
- Inside the SPA use TanStack `<Link preload="intent">`; links to public pages use `<a>`.

## 8. Testing
- Vitest for unit/integration; Postgres via docker (test DB, migrations applied, truncated per test file). Playwright + axe for E2E/a11y in Phase 9.
- Mandatory tests for: JWT verification, data isolation (every router), RLS, cascade deletes, encryption, webhook signatures, sending email (+history tx), AI follow-up limit, approval-required writes.
- Vendor clients are mocked at the `clients/*` boundary; never call real Google/OpenAI in CI.
- A task with critical-path code is not Done without its tests passing.

## 9. Commits
- Conventional Commits: `feat(gmail): …`, `fix(auth): …`, `chore(db): …`, `docs: …`, `test(ai): …`, `refactor(…)`.
- Small commits, one concern each. Migrations in their own commit with the schema change.
- Work directly on `main`; no feature branches (your decision, 2026-12-07).
- Never commit `.env*` (except `.env.example`) or generated secrets.

## 9a. Dependencies
- Always the newest **compatible** release. Before upgrading a major, check peer ranges (`npm view <pkg> peerDependencies`); if a peer blocks it, pin the newest compatible version and record why in MEMORY.md (Dependency matrix).
- Exact versions in `package.json` for frameworks (next, react, typescript, @trpc/*, drizzle-*), caret for the rest; lockfile always committed.
- Never add a dependency without noting it in MEMORY.md; never add an icon library other than `iconoir-react`.
- Runtime: Node 26 LTS (26.14.0), pnpm 12 (12.26.0, pinned in root `packageManager`).
- pnpm 12 runs dependency install scripts only for packages listed in `allowBuilds`, and holds back releases younger than its minimum release age unless they are listed in `minimumReleaseAgeExclude` (both in `pnpm-workspace.yaml`). Review new entries there in every dependency change.

## 10. Commands (keep in sync with MEMORY.md)
`pnpm install` · `pnpm dev` · `pnpm build` · `pnpm check-types` · `pnpm lint` · `pnpm test` · `pnpm db:generate` · `pnpm db:migrate` · `pnpm db:check` · `pnpm db:seed` · `pnpm keys:rotate` · `ngrok http 8000`