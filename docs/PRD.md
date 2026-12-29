# Product Requirements Document

> Product: **OneDesk — a single desk for all your work tools.**
> Status: Revision 3 (Step A sync: Q14–Q17 decided, Corsair 0.2 findings, mobile-readiness). Last updated: 2026-12-07.

## 1. Vision

One calm, fast place to handle email, calendar and the rest of your work apps — designed so that someone who has never heard the word "OAuth" can connect their accounts, see what matters first, and get things done by clicking a big obvious button or typing a sentence.

## 2. Problem

- Gmail and Google Calendar take more clicks than they should. Common jobs (reply, schedule a meeting with a Meet link, find "that email from last month with the PDF") require menus, operators like `has:attachment after:2026/01/01`, or switching tabs.
- Everyone works differently, but the tools impose one workflow (Google's, Superhuman's, etc.).
- Important email is buried among newsletters and notifications. Users have no simple sense of priority.
- Work is spread over Gmail, Calendar, Drive, Sheets, Docs, Meet, Slack, GitHub and Jira, each with its own UI.
- Non-technical users are intimidated by settings, filters, permissions and connection screens.

## 3. Target users

| Segment | Description |
|---|---|
| Primary | Busy professionals (founders, managers, assistants, freelancers) who live in Gmail + Calendar |
| Explicitly supported | **Non-technical users**: no keyboard shortcuts, no search operators, no jargon; rely on big buttons, plain language and chat |
| Secondary | Power users who want keyboard shortcuts, command palette and advanced search |
| Tertiary | Small teams using Slack / GitHub / Jira alongside Google Workspace |

## 4. Personas

1. **Maria, 54, office manager (non-technical).** Uses Gmail on a laptop all day. Scared of "breaking something". Needs: clear labels, confirmation before anything is sent, undo, help at every step.
2. **Dev, 31, startup founder (power user).** 300 emails/day, back-to-back meetings. Needs: priority sorting, keyboard shortcuts, instant search, "send invite + email" in one sentence.
3. **Aisha, 27, freelance designer.** Juggles clients across Gmail, Drive and Slack. Needs: one place to see what is urgent, quick scheduling with Meet links.
4. **Tom, 40, engineering lead.** Gmail + Calendar + GitHub + Jira. Needs: integrations in one place, AI that can act across apps.

## 5. User stories

### Dashboard (home of the signed-in app)
- As Maria, when I open OneDesk I am greeted by name with a greeting that matches my time of day (morning / afternoon / evening / night, in my own time zone) and a short motivating quote that changes every day.
- As Dev, the dashboard shows at a glance what I missed since I was last here, my newest incoming mail, and my upcoming meetings, all from my real data.
- As Dev, I press a shortcut (`⌘J` / `Ctrl J`) anywhere in the app to open a searchable Overview of missed items, incoming mail and upcoming meetings, and jump straight to any of them.

### Plans and billing
- As Aisha, I can upgrade to Pro from Settings and pay with Razorpay (cards, UPI, netbanking), and Pro unlocks immediately after payment is confirmed.
- As any user, I can see my plan, my AI usage this period, and my payment history, and cancel Pro.

### Onboarding and account
- As Maria, I can sign up with Google or with email + password, and I get a code by email to confirm it is me.
- As Maria, if I forget my password I can reset it with a code, with clear plain-language instructions.
- As any user, I see an onboarding checklist (connect Gmail → connect Calendar → see your priority inbox → try the assistant) that tells me what to do next.
- As any user, I can see where I am signed in, sign out, and delete my account and all my data.

### Integrations
- As Maria, I can open "Connect apps" and follow a step-by-step guide for each app with a progress indicator, and see clearly whether each app is connected.
- As any user, I can disconnect and reconnect an app, and I am told plainly when an app needs reconnecting.

### Email
- As Dev, my inbox shows instantly (from cache) and refreshes quietly in the background.
- As Dev, every email shows a priority (Urgent / Important / Normal / Low) and I can filter by it or correct it.
- As Maria, I can read, reply, forward, archive, label and compose with large clear buttons, and I always see a preview and can undo after sending.
- As Maria, I can search with friendly filters (From, Date range, Has attachment, Label, Unread) without typing special syntax.
- As Dev, I can search my whole mailbox and calendar by meaning ("the invoice from the design agency") in under a second.
- As any user, new emails appear on their own without refreshing.

### Calendar
- As Dev, my calendar opens on a 7-day view by default and I can switch to Month.
- As Aisha, I can create an event, invite people and add a Google Meet link in a few clicks, and invitees are emailed.
- As any user, calendar changes made elsewhere appear automatically.

### AI assistant
- As Dev, I can type "Send a calendar invite to friend@corsair.dev at 9 AM next Thursday and email him saying I look forward to our meeting" and see a preview of both actions before anything is sent.
- As Maria, the assistant asks me at most a couple of quick questions, then proposes an action.
- As Dev, I can add my own OpenAI, Google Gemini or Anthropic (Claude) key on a simple "Your AI key" screen, check that it works before saving, and remove it. My keys are stored encrypted and never shown back in full. With my own key I have no daily chat limit.
- As a Pro user without my own key, I can use OneDesk's built-in AI within a daily limit.
- As any user, I can see my recent assistant conversations in a small side panel and reopen one.

### History
- As Maria, I can see a full, filterable log of everything done through the app (by me or the assistant) with times and details, and undo where possible.
- As Dev, I can see a chart of my activity per day and type.

### Feedback
- As any user, I can submit a feature request or feedback in seconds, see it appear immediately, upvote others' requests and see their status (open / planned / done).

### Productivity
- As Dev, I can do everything common from the keyboard and press `?` to see all shortcuts, and `⌘K` / `Ctrl K` for a command palette.

### Public pages
- As a visitor, I understand what the app does from the home page through animation and screenshots, not paragraphs.
- As a visitor, the How it works page shows me the flow (connect → sync → prioritise → chat to act → history) visually.

## 6. Functional requirements

### 6.1 Authentication (Clerk)
- FR-A1 Google login via Clerk Google social connection, on both sign-in and sign-up.
- FR-A2 Custom email/password sign-up and sign-in forms (shadcn + react-hook-form + zod) using Clerk `useSignUp` / `useSignIn`.
- FR-A3 Email verification code step (`input-otp`).
- FR-A4 Password rules + strength meter, show/hide toggle.
- FR-A5 Forgot password + reset with code.
- FR-A6 Plain-language errors, loading/disabled states, rate-limit and lockout messages.
- FR-A7 Sign-out, active session list (revoke other sessions), account deletion that removes all our data and the user's Corsair-stored data.
- FR-A8 No raw passwords in our code, logs or DB.

### 6.2 Integrations (Corsair)
- FR-I1 `/app/integrations` lists Gmail, Google Calendar, Google Meet, Google Drive, Google Sheets, Google Docs, Slack, GitHub, Jira.
- FR-I2 Each has a step-by-step guide (plain language), progress state, status (Not connected / Connecting / Connected / Needs reconnecting / Error), connect, disconnect, reconnect.
- FR-I3 Every connection is per user (Corsair multi-tenancy, tenant = our `users.id`).
- FR-I4 After connecting, the user returns to where they started (the web page now, the mobile app later) through an allowlisted `returnTo` (ARCHITECTURE §17).

### 6.3 Gmail
- FR-G1 Inbox list (virtualised), thread view, compose, reply, reply-all, forward, drafts, archive, trash, labels (apply/remove/create), read/unread, star.
- FR-G2 Cached in Postgres; stale-while-revalidate; optimistic updates.
- FR-G3 Priority badge per email; filter by priority; user override.
- FR-G4 Advanced search UI with friendly filters → compiled to Gmail query via Corsair; plus local and vector search.
- FR-G5 Real-time new mail via Corsair webhooks (Gmail via Pub/Sub watch).
- FR-G6 Confirmation preview + undo-send window before any send.

### 6.4 Calendar
- FR-C1 7-day view (default), Month view toggle; remembers preference.
- FR-C2 Create/edit/delete events, invite attendees (`sendUpdates`), add Google Meet link (`conferenceData.createRequest`).
- FR-C3 Cached + real-time updates via webhooks.

### 6.5 Other integrations (Phase 6)
- FR-O1 Drive: list/search recent files, open link, upload (where supported).
- FR-O2 Sheets: list spreadsheets, read values, append row.
- FR-O3 Docs: list/search docs, read plain text, create doc from markdown.
- FR-O4 Meet: create a meeting space link; list recent conference records.
- FR-O5 Slack: list channels, read recent messages, post a message (with confirmation).
- FR-O6 GitHub: list assigned issues/PRs, create issue (with confirmation).
- FR-O7 Jira: list assigned issues, create/transition issue (with confirmation).
- FR-O8 Each also exposed to the AI assistant as allowlisted tools.

### 6.6 AI
- FR-AI1 The app's own key is Google Gemini, default model `gemini-3.5-flash-lite` (D120; provider and model configurable via env, OpenAI still possible); the app's own key only ever uses cheap models. With their own key, users may pick from an allowlist that includes larger models (they pay their provider) — Q15.
- FR-AI2 BYO keys: OpenAI (all plans); Google Gemini and Anthropic Claude (Pro plan). Tabs per provider, provider-specific help text and key-prefix hint, "Check key" (live validation call), Save, Remove. Encrypted, never returned, removable, last-4 shown. Follows the reference UI.
- FR-AI2b Key resolution: user's own key (no daily limit) → else app key only for Pro users (daily limit from `plan_limits`) → else AI features show a plain-language prompt to add a key or upgrade. Keyword search, inbox and calendar keep working without AI.
- FR-AI3 Follow-up questions: default 2 per task, hard ceiling 3 (code + DB CHECK).
- FR-AI4b Two-step send: preview card → Approve → confirmation dialog ("Send this email to Sam?") → execute. Nothing is sent without both.
- FR-AI4 Agent chat that sends email and calendar invites via Corsair, always with a confirmation preview card.
- FR-AI5 Priority classification (Urgent/Important/Normal/Low) from subject + body.
- FR-AI6 In-chat history panel (recent sessions/actions, reopen, link to full history).

### 6.7 History
- FR-H1 `/app/history`: full log, filters by type and date, detail view, undo where possible.
- FR-H2 EvilCharts activity graph (actions per day, by type).
- FR-H3 In-chat panel reads the same module.

### 6.8 Feature requests
- FR-F1 `/app/requests`: quick form, optimistic insert + toast, upvote list, status (open/planned/done).

### 6.9 Settings
- FR-S1 Theme (system/light/dark), default calendar view, week start, time zone, undo-send seconds, shortcuts on/off, AI keys, plan display, sessions, delete account.

### 6.10 Shortcuts
- FR-K1 Compose, reply, archive, search, next/prev, switch calendar view, go-to tabs, command palette, help overlay (`?`). See `/docs/DESIGN.md` §Keyboard map.

### 6.11 Dashboard
- FR-D1 `/app` (dashboard) is the landing route after sign-in.
- FR-D2 Time-of-day greeting computed from `user_settings.timezone` (morning 05:00–11:59, afternoon 12:00–16:59, evening 17:00–21:59, night 22:00–04:59) with the user's first name from their profile.
- FR-D3 Daily quote from the `quotes` table (seeded, admin-editable), chosen deterministically per user per local day; no quote text in source code.
- FR-D4 Widgets: Missed (unread Urgent/Important mail received since `users.last_seen_at`, plus meetings that started while away), Incoming mail (latest unread), Upcoming meetings (next 24 h), plus quick stats; every value comes from the API, none hard-coded.
- FR-D5 Overview palette on `⌘J` / `Ctrl J`: one searchable list grouped Missed / Incoming mail / Upcoming meetings, Enter opens the item.

### 6.12 Billing (Razorpay)
- FR-B1 Plans `free` and `pro`; Pro bought through Razorpay Subscriptions (Checkout in the browser, server-created subscription).
- FR-B2 Plan changes only from verified Razorpay webhooks (HMAC-SHA256 `X-Razorpay-Signature`), never from the client.
- FR-B3 Usage metering per user per day (AI chat messages, classifications, embeddings) in `ai_usage`; limits per plan from the `plan_limits` table (not hard-coded). Seeded defaults (Q14): Pro ₹499/month, no annual plan; Pro daily caps 200 AI chat messages, 2,000 priority classifications, 5,000 embeddings.
- FR-B4 Billing page: current plan, usage this period, invoices/payments, cancel.

### 6.13 Public pages
- FR-P1 `/` home: animated hero/demo loop, scroll animations, screenshots, CTA; navbar: How it works, Sign in, Get started, theme toggle.
- FR-P2 `/how-it-works`: animated step flow, animated data-flow diagram, EvilCharts with **clearly labelled illustrative demo data**, real UI screenshots, `prefers-reduced-motion` respected.

## 7. Non-functional requirements

| ID | Requirement | Target |
|---|---|---|
| NFR-1 | Inbox first content paint after app shell (warm cache) | < 300 ms |
| NFR-2 | Click feedback on any action | < 100 ms (optimistic UI) |
| NFR-3 | Vector + keyword search, 50k emails/user | p95 < 1 s |
| NFR-4 | New email visible after webhook delivery | < 5 s |
| NFR-5 | No blocking spinners in the signed-in app | Skeletons only |
| NFR-6 | Accessibility | WCAG 2.2 AA, full keyboard use |
| NFR-7 | Responsive | 360 px → wide desktop |
| NFR-8 | Security | See `/docs/SECURITY.md`; zero cross-tenant reads in tests |
| NFR-9 | AI cost | Cheap models only; per-user rate limits |
| NFR-10 | Reliability | Idempotent webhooks; graceful API shutdown |
| NFR-11 | Reduced motion | All animations honour `prefers-reduced-motion` |

## 8. Success metrics

- Activation: % of sign-ups that connect Gmail + Calendar within first session (target ≥ 60%).
- Time-to-inbox: median time from opening `/app` to interactive inbox (target < 1 s).
- Clicks-to-schedule: create event with Meet link + invite in ≤ 4 clicks.
- Weekly active users using the assistant (target ≥ 30% of WAU).
- Priority accuracy: % of priorities not overridden by the user (target ≥ 85%).
- Non-technical usability: task success ≥ 90% in moderated tests with non-technical participants (connect Gmail, reply, schedule).
- Feature requests submitted per 100 WAU (signal of engagement).

## 9. Out of scope (for this build)

- Non-Google email/calendar (Outlook etc.), even though Corsair supports them.
- Native mobile apps in this build (responsive web only). The code must stay mobile-ready so a later React Native / Expo app reuses the backend and shared logic (ARCHITECTURE §17).
- Team/shared inboxes and delegation.
- Heavy/expensive LLMs.
- Offline mode.

## 10. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Corsair MCP `run_script` executes model-written JS in our API process (`new Function`) and can reach `process.env` / network | Critical: prompt-injected email could exfiltrate secrets | **Decided:** `run_script` not exposed; allowlisted typed tools over tenant-scoped Corsair |
| Corsair management routes (`/tenants`, etc.) have no built-in auth | High: tenant enumeration | Only mount Hub delivery publicly; call `corsair.manage.*` in-process behind `protectedProcedure` |
| Gmail restricted scopes require Google OAuth verification / security assessment for production | High: launch blocker | Start verification early; dev uses test users |
| Gmail real-time requires a Google Cloud Pub/Sub topic + `users.watch` renewal (~7 days) | Medium | Document GCP setup; scheduled renewal job |
| Webhooks are not guaranteed (Corsair docs) and you asked for no polling | Medium: missed updates | **Decided (D17):** one-off reconciliation sync on app open (> 15 min away) and on reconnect; no timers |
| GPT-4o mini snapshot reportedly scheduled for shutdown ~Jan 2027 (secondary source, unverified) | Medium | Model ID in env; re-check official OpenAI deprecations page in Phase 5 |
| Recharts 2.15.4 (starter) vs 3.x (EvilCharts) | Medium | Upgrade to Recharts 3, migrate shadcn `chart.tsx` |
| "Latest everything" vs ecosystem limits: TypeScript 7.0 is not supported by `typescript-eslint` (<6.1), ESLint 10 not by `eslint-plugin-react` (≤9.x), `zod-openapi` 6 not by `trpc-to-openapi` (^5.4.4) | High: would break lint/build | Newest compatible applied in T1.5 (2026-12-07): TS 6.0.3, ESLint 9.39.5, zod-openapi 5.4.6; recorded in MEMORY; revisit when peers catch up |
| Free users get no AI without their own key (your Q13 answer) | Medium: non-technical free users may not understand why AI is off | Clear empty states + one-click "Add key" / "Upgrade"; inbox/calendar/keyword search unaffected |
| Razorpay needs a KYC-verified merchant account; Subscriptions must be enabled | Medium: launch blocker for Pro | Test mode keys in dev; document setup |
| Corsair plugins need `zod ^4` | Resolved | Starter already on zod 4.3.5 |
| Corsair is pre-1.0 (now 0.2.63; 0.1 → 0.2 renamed `approval` to `permissions` and added options) | Medium | Wrap in `clients/corsair.ts`; pin exact versions; re-verify against the package source before each Corsair phase (done 2026-12-07, MEMORY) |
| Corsair 0.2 has one project-wide connect return URL (`hub.redirectURL`), not one per link | Medium: breaks per-link `returnTo` (web vs mobile) | Decided (Q18): Hub returns to `GET /integrations/return`, which redirects to the stored, allowlisted `returnTo` (Q18) |
| pnpm 12 supply-chain defaults (build scripts need approval; very new releases held back) | Low: surprise install failures | `allowBuilds` and `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`, reviewed in PRs (MEMORY) |
| Docs and Meet plugins are not listed in Corsair's public catalog | Low | Packages exist and accept corsair 0.2 (verified 2026-12-07: googledocs 0.1.7, googlemeet 0.1.3); endpoints exercised in Phase 6; fallbacks in TRACKER |
| ~~Starter does not typecheck~~ — corrected: it does (verified 2026-12-07); after the upgrade `check-types` passes in all 6 packages | — | Resolved |
