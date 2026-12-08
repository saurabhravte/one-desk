# Design System

> Status: Revision 3 (2026-12-07). Reference images received: **A** "Your AI key" screen and **B** dashboard layout (§5.1). Layouts follow them closely; anything unclear → ask. The Home (landing) page has no reference image yet.

## 1. Principles

1. **What matters most is biggest.** Urgent mail and today's meetings get the most visual weight; everything else recedes.
2. **Warm and focused.** Cream/espresso surfaces, burnt orange only where action matters (≈10–15%), steel blue for small touches. State never relies on colour alone.
3. **Plain language.** "Connect Gmail", not "Authorize OAuth scope".
4. **Nothing irreversible without a preview.** Every send shows a preview; every destructive action has Undo.
5. **Instant feedback.** Every click reacts within 100 ms (optimistic UI, pressed states, skeletons). No blocking spinners.
6. **Keyboard optional, never required.**

## 2. Colour tokens (OneDesk palette: burnt orange, smoke brown, steel blue)

Source: your poster palette (Revision 2 replaces the earlier monochrome brief). Implemented in `apps/web/app/globals.css` as raw tokens on `:root` (light) and `.dark` (dark, set by `next-themes` with `attribute="class"`; system default), then mapped onto the shadcn variables so every existing component picks them up.

These tables are the source of truth for tokens, kept as data so a future mobile theme can mirror them (ARCHITECTURE §17). No hard-coded colours in TSX.

### 2.1 Raw palette

| Role | Light | Dark | Use (share of page) |
|---|---|---|---|
| `--bg` background | `#F7F0E6` warm cream | `#1C110D` | page |
| `--surface` cards, navbar, popovers | `#FFF9F1` | `#2A1A14` | surfaces |
| `--text` | `#2A1A14` | `#F3EBE0` | body text |
| `--muted` | `#7A6A5E` | `#B8A99A` | secondary text |
| `--primary` burnt orange | `#C9521A` | `#F07A35` | CTAs, links, active nav, one bold frame/underline (~10–15%) |
| `--primary-strong` (accessible text/button fill) | `#B94B18` | `#F07A35` | primary buttons and orange text at normal size (light mode) |
| `--secondary` smoke brown | `#5A3524` | `#8A5239` | section backgrounds, borders, footer, secondary buttons |
| `--secondary-text` | `#5A3524` | `#B36B4A` | brown used as text (dark mode needs the lighter shade) |
| `--accent` steel blue | `#5B6F8C` | `#8FA3BF` | badges, hover glows, icons, focus rings (~5%; never large areas) |

### 2.2 Contrast (WCAG 2.2, measured)

| Pair | Light | Dark |
|---|---|---|
| text / bg | 14.77 ✓ | 15.65 ✓ |
| muted / bg, surface | 4.58 / 4.96 ✓ | 8.09 / 7.31 ✓ |
| `--primary` as text / bg | 3.94 ✗ (large or decorative only) | 6.64 ✓ |
| `--primary-strong` as text / bg | 4.55 ✓ | 6.64 ✓ |
| button label on primary fill | `#FFF9F1` on `#B94B18`: 4.92 ✓ | `#1C110D` on `#F07A35`: 6.64 ✓ |
| `--secondary` as text / bg | 9.42 ✓ | 2.95 ✗ → use `--secondary-text` `#B36B4A`: 4.51 ✓ |
| accent as text / bg | 4.53 ✓ | 7.19 ✓ |

Rule: in light mode, orange at normal text size always uses `--primary-strong`; the exact poster orange `#C9521A` is for the hero frame, display headings ≥ 24 px bold, and illustrations.

### 2.3 Mapping onto shadcn tokens

| shadcn variable | Light | Dark |
|---|---|---|
| `--background` / `--foreground` | bg / text | bg / text |
| `--card`, `--popover` (+ `-foreground`) | surface / text | surface / text |
| `--primary` / `--primary-foreground` | `#B94B18` / `#FFF9F1` | `#F07A35` / `#1C110D` |
| `--secondary` / `--secondary-foreground` | `#5A3524` / `#FFF9F1` | `#8A5239` / `#F3EBE0` |
| `--accent` / `--accent-foreground` (hover fills) | steel blue at 12% over surface / text | steel blue at 16% over surface / text |
| `--muted` / `--muted-foreground` | `#EFE5D8` / `#7A6A5E` | `#33221B` / `#B8A99A` |
| `--border`, `--input` | `#E3D5C4` | `#3D2A21` |
| `--ring` | `#5B6F8C` (steel blue focus ring) | `#8FA3BF` |
| `--destructive` | `#B3261E` (Q16 decided: destructive actions only — Delete, Disconnect, Remove key — so they never look like the orange "Send") | `#F2B8B5` |
| `--chart-1…5` | `#C9521A`, `#5A3524`, `#5B6F8C`, `#7A6A5E`, `#E3A27A` | `#F07A35`, `#B36B4A`, `#8FA3BF`, `#B8A99A`, `#F5B98F` |
| `--sidebar` / `--sidebar-primary` / `--sidebar-accent` | `#FFF9F1` / `#B94B18` / steel-blue 12% | `#2A1A14` / `#F07A35` / steel-blue 16% |

Signature touch: a 1.5 px `--primary` outline frame around the landing hero and the dashboard greeting card, echoing the poster rectangle.

### 2.4 Priority badges

| Level | Treatment |
|---|---|
| Urgent | Solid `--primary` pill, label text, `WarningCircle` icon, row text 600 |
| Important | Outlined `--secondary` pill, `Star` icon, 600 |
| Normal | No pill in rows (shown in detail), 500 |
| Low | Muted text, 400 |

Colour is never the only signal: every level has text and an icon.

## 3. Typography: Manrope

Self-hosted with `next/font/local` from `@fontsource-variable/manrope` 5.3.2 (OFL-1.1; files and licence in `apps/web/app/fonts/`), so builds never depend on Google Fonts being reachable. Variable weights 200–800, `display: 'swap'`. Latin (`--font-manrope`, preloaded) plus Latin Extended (`--font-manrope-ext`, loaded only when a page uses one of its characters, e.g. ₹), both in `--font-sans` (`app/fonts.ts`, `globals.css`). Mono stays the system mono stack (for code/shortcut keys only). The scale below is available as Tailwind utilities: `text-display` (responsive), `text-h1`, `text-h2`, `text-h3`, `text-button`, `text-label`, `text-body` (the body default), `text-meta`, `text-lead`.

| Role | Size / line height | Weight | Tracking |
|---|---|---|---|
| Display (hero) | 56/60 → 40/44 mobile | **800** | -0.03em |
| H1 page title | 30/36 | **700** | -0.02em |
| H2 section | 22/28 | **600** | -0.01em |
| H3 card title | 18/24 | **600** | |
| Buttons, active nav | 15/20 | **600** | |
| Labels, UI text, nav | 14/20 | **500** | |
| Body | 15/24 | **400** | |
| Small / meta | 13/18 | **500** | |
| Large secondary / decorative (hero sub-line, big stats captions) | 24/32 | **300** (or **200** for numerals ≥ 48 px) | |

Minimum body size 15 px; minimum UI text 13 px. Never use 200/300 below 20 px (legibility).

## 4. Icons: Iconoir only

- Package: `iconoir-react` (v7). `lucide-react` is removed after replacing imports in `components/ui/*`.
- Global defaults via `<IconoirProvider iconProps={{ strokeWidth: 1.6, width: '1.25em', height: '1.25em' }}>` in `providers/global.tsx`.
- Size scale: **16 px** (inline, dense lists), **20 px** (default UI), **24 px** (primary actions, nav), **32 px** (empty states). One stroke width: **1.6** everywhere.
- Icon-only buttons always have `aria-label` and a tooltip.
- Loading indicator: `components/ui/spinner.tsx` is a plain ring (Iconoir has no spinner glyph); it is not an icon.
- The shadcn CLI has no Iconoir mapping: after `shadcn add`, swap the generated `lucide-react` imports for Iconoir (lucide is not installed, so typecheck fails until you do).
- Lucide → Iconoir replacements used by shadcn components (verify names against the installed version in Phase 1):

| lucide | Iconoir |
|---|---|
| Check | Check |
| X | Xmark |
| ChevronDown / Up / Left / Right | NavArrowDown / Up / Left / Right |
| ChevronsUpDown | DataTransferBoth (verify) |
| MoreHorizontal | MoreHoriz |
| Circle | Circle |
| Dot | Circle (filled via `fill="currentColor"`) |
| Search | Search |
| Minus | Minus |
| PanelLeft | SidebarCollapse / SidebarExpand |
| GripVertical | DragHandGesture (verify) or custom 6-dot SVG |
| ArrowLeft / ArrowRight | ArrowLeft / ArrowRight |
| Loader2 / LoaderCircle | not used: skeletons instead; if needed, `RefreshDouble` with spin, `aria-hidden` |
| CalendarIcon | Calendar |

App icons: Home `HomeSimple` (verify), Inbox `Mail`, Compose `EditPencil`, Calendar `Calendar`, Assistant `Sparks`, Search `Search`, History `ClockRotateRight`, Integrations `ViewGrid` / `Plug` (verify), Requests `LightBulbOn`, Settings `Settings`, Archive `Archive`, Trash `Trash`, Label `Label`, Send `SendDiagonal`, Attachment `Attachment`, Undo `Undo`, Meet `VideoCamera`, Theme `SunLight` / `HalfMoon` / `Computer`.

## 5. Layout

### Signed-in app (`/app/*`)
- **Dashboard (`/app`, first nav item "Home", landing route after sign-in; layout per reference B, §5.1):** greeting card framed by a thin orange outline: `Good morning, Priya` (700) + date/time in the user's zone + today's quote (300, italic, attributed). Below, three columns (stacked on mobile): **Missed since you were away** (count + list), **Incoming mail** (latest unread with priority pill), **Upcoming meetings** (next 24 h, "Join" button when a Meet link exists and the meeting starts within 10 min). A small stats row (unread, meetings today, AI actions this week). A muted "Last updated {n} sec ago" line under the greeting (freshness from the latest sync/realtime timestamp). Greeting period from `user_settings.timezone`: morning 05:00–11:59, afternoon 12:00–16:59, evening 17:00–21:59, night 22:00–04:59. All values from `dashboard.summary`; skeletons while loading; friendly empty states ("No meetings today. Enjoy the focus time."); until Gmail/Calendar are connected, empty states point to Connect.
- **Overview palette (`⌘J` / `Ctrl J`, also a "Quick overview" button on the dashboard):** `command` dialog with groups Missed / Incoming mail / Upcoming meetings, fuzzy search over subject, sender, title, attendee; Enter opens the thread or event.
- **Your AI key (`/app/settings/ai-key`, matches reference A, §5.1):** page title "Your AI key" (700) + one-paragraph explanation; segmented tabs **OpenAI · Google Gemini · Anthropic (Claude)** (active tab = primary-tinted fill); label "API key" + input "Paste your key" + ghost button **Check key**; provider help line ("From console.anthropic.com, API keys. Starts with sk-ant-."); note "Your key is stored encrypted. You pay your provider for what you use."; **Save** (disabled until the key has passed Check); footer recommendation to remove the key when done and disable it at the provider. Saved state shows `•••• last4`, added date, **Remove key**. Pro-only providers show a lock and "Available on Pro" with an Upgrade link. All provider names, help text and prefixes come from `ai.providers` (API), not hard-coded in the component. Explanation copy, adapted from the reference per Q15: "OneDesk comes with a few AI models for suggestions and the chat. To use other models, add your own OpenAI, Gemini or Claude key: OneDesk uses it instead, with no daily chat limit." Footer: "We recommend removing your key here once you are done, and disabling it with your provider too. That is the best practice for any API key: make a new one when you next need it." Error copy: "That key didn't work. Check you copied all of it." The input is cleared after save.
- **Billing (`/app/settings/billing`):** plan card (Free/Pro, price and limits from `billing.plans`), usage bars for today/this period, Upgrade (opens Razorpay Checkout), payment history table, Cancel Pro.
- shadcn `sidebar` (collapsible to icons; `sheet` on mobile). Nav order by importance: **Home**, Inbox, Calendar, Assistant, Search, History, Connect apps, Requests, Settings. Sidebar structure per reference B (§5.1). Unread/urgent counts as text badges.
- Top bar: global search field (opens `/app/search` with friendly filters), Compose button (primary, always visible), theme toggle, account menu.
- **Inbox:** two panes ≥ 1024 px (list 400 px + reading pane); single pane with back button on mobile. Priority tabs above the list: All · Urgent · Important · Normal · Low. Rows: sender (600 when unread), subject, snippet, time, priority pill, attachment icon. Hover reveals Archive / Mark read / Snooze-free quick actions (big hit areas 40 px).
- **Thread:** messages stacked, latest expanded; sticky action bar (Reply, Reply all, Forward, Archive, Label, Trash).
- **Compose:** `drawer` on mobile, docked panel on desktop; fields To, Cc (hidden behind "Add Cc"), Subject, Body; "Preview & send" → preview → Send → undo toast.
- **Calendar:** 7-day grid (default), Month toggle (segmented control), Today button, prev/next. Current time line. Click empty slot → quick-create popover (title, time, guests, "Add Google Meet link" switch, on by default if guests present). Event chips: solid for accepted, outlined for tentative, struck-through for cancelled.
- **Assistant:** chat center; preview cards for pending actions with Approve / Edit / Cancel; collapsible **history panel** on the right (`sheet` on mobile) listing recent sessions and AI actions with "View full history".
- **Integrations:** grid of app cards with status chip; clicking opens a stepper (`Step 1 of 3`) in a `sheet`.
- **History:** activity chart at top (EvilCharts bar/area), filters (type multi-select, date range), list with expandable detail and Undo.
- **Requests:** form at top (title, details, type), list below sorted by votes with status chips.
- **Settings:** sections: Appearance, Calendar, Email (undo-send), Assistant & keys, Shortcuts, Account (sessions, sign out, delete).

### Public pages
- Navbar: logo, How it works, Sign in, **Get started** (primary), theme toggle. Sticky, blurred background.
- Home: hero (display headline ≤ 8 words, one sub-line, CTA) + looping product demo animation; then 3–4 scroll-revealed sections each = one screenshot + one short line; final CTA.
- How it works: animated 5-step flow, animated data-flow diagram, 3 EvilCharts with an "Illustrative demo data" caption on each, screenshots.

### 5.1 Reference images (follow closely)

**A. "Your AI key"** (`api_key_tab.png`) → `/app/settings/ai-key`. Dark theme; warm espresso-to-black gradient with a faint honeycomb pattern top-right (decorative, `aria-hidden`, honours reduced motion and contrast). Title "Your AI key" (700, H1); one muted paragraph; a **segmented tab bar** in a rounded bordered container (OpenAI · Google Gemini · Anthropic (Claude)): active tab = dark burnt-orange (primary-tinted) fill with light text, inactive = muted text; label "API key" (500); wide rounded input "Paste your key" with a ghost **Check key** button to its right; provider help line under the input (from `ai.providers`, e.g. "From console.anthropic.com, API keys. Starts with sk-ant-."); spacer; "Your key is stored encrypted. You pay your provider for what you use."; **Save** (disabled, grey, until Check passes); small muted footer recommendation. Saved state: `•••• last4`, date added, **Remove key** (destructive red, confirm, Undo-safe). Pro-only providers for free users: lock icon + "Available on Pro" + Upgrade link.

**B. Dashboard layout** (`dashboard_image_ref.jpg`; a third-party mock-up used only as a **layout and style** reference — never copy its brand, name, logo or data). Light theme with white cards on a soft background, generous whitespace, soft rounded corners, subtle borders. Applied with the OneDesk palette in both themes.
- **Sidebar (left):** logo + "OneDesk" top-left with a collapse button; a selector card with a chevron (OneDesk: connected Google account switcher); nav items with icons, some with count badges and expand chevrons; grouped sections with small muted headings and a "+" button (OneDesk: a "Connected apps" group listing connected integrations, "+" opens `/app/integrations`); a **user card pinned to the bottom** (avatar, name, plan badge such as "Pro plan", chevron menu); then **Settings** and **Log out** links.
- **Main area:** large heading with the time-of-day greeting ("Good morning, {firstName}", §5) and a muted "Last updated 30 sec ago" subline. A **row of KPI cards**: small tinted icon chip + title, large number (700–800), change indicator (arrow icon + sign + text, e.g. "▲ +4.02% vs last week" — never colour alone; palette tones, not green/red), a compact **dot-matrix bar sparkline** on the right, a small corner arrow link to the related page. OneDesk KPIs: Unread / Urgent, Meetings today, Missed since away, AI actions this week.
- A **large chart card**: headline number + change, a pill badge, a segmented range control (Day / Week / Month), a dot legend, and a **dot-matrix chart** with a vertical "now" divider, faded dots for the projected part and a small annotation pill. OneDesk: mail volume by priority over time, EvilCharts with chart tokens + patterns.
- A **table card** ("Recent …") with sortable headers (sort icon) and avatar + name cells. OneDesk: Incoming mail / Upcoming meetings.

**Home (landing) page:** no reference image; built from §5 "Public pages" and this design system. Ask for a reference if one exists.

## 6. States

| State | Pattern |
|---|---|
| Loading | `skeleton` shaped like the final content; never a full-page spinner. Cached data shows immediately; background refresh shows a 2 px top progress hairline only. |
| Empty | `empty` component: 32 px icon, one-line title, one-line help, one primary button (e.g. Inbox empty + not connected → "Connect Gmail"). |
| Error | Inline `alert` with plain cause + action ("We couldn't reach Gmail. Try again" / "Reconnect Gmail"). Never stack traces. Toast for transient errors. |
| Offline | Top banner "You're offline. Showing saved emails." |
| Needs reconnect | Banner on affected pages + status on Integrations. |
| Optimistic | Change applies instantly; react-hot-toast notification with an Undo button for 6 s; on failure, roll back + error toast. |
| Notifications | `react-hot-toast` only (shadcn `sonner` removed). One `<Toaster position="bottom-right">` in `providers/global.tsx`, styled with surface/text/border tokens, `aria-live` region kept. Helpers in `lib/notify.ts`: `notify.success`, `notify.error`, `notify.undo(message, onUndo)` (custom toast with button), `notify.promise`. Max 3 visible. |
| Onboarding | Checklist card (dashboard and Inbox) until complete, reflecting real progress: Connect Gmail → Connect Calendar → See your priority inbox / try a priority filter → Ask the assistant → Learn shortcuts. Dismissible. |

## 7. Motion (`motion` package)

- Durations: micro 120 ms, small 180 ms, panel 240 ms, page 280 ms. Easing `cubic-bezier(0.2, 0, 0, 1)`.
- Micro-interactions: button press scale 0.98, list row archive = slide + collapse, toast enter/exit, sidebar collapse, preview card reveal.
- Landing: hero demo loop (fake cursor composes a sentence → preview cards appear → inbox re-sorts by priority), scroll reveals (`whileInView`, once), step-flow progress line.
- `prefers-reduced-motion: reduce` → `MotionConfig reducedMotion="user"`: fades only, no movement/looping; demo loop shows static frames with Next/Prev buttons.

## 8. Charts (EvilCharts on Recharts 3)

- Series colours come only from `--chart-1…5` (orange, brown, steel blue, muted, light orange) so charts match both themes.

- Installed from the EvilCharts shadcn registry (`recharts-*` items only, not ECharts) into `components/evilcharts/`.
- Series also stay distinguishable without colour via: **line style** (solid / dashed / dotted), **area pattern** (solid, hatched, dotted, lines variants EvilCharts provides), **direct labels** at line ends, and legend shapes.
- Max 4 series per chart. Tooltips show value + series name in text.
- Every chart has a text alternative (`aria-label` summary + a visually hidden table).
- How it works charts carry the caption **"Illustrative demo data"**.

## 9. Keyboard shortcut map

Implemented with one registry (`components/shortcuts/registry.ts`), shown in the `?` overlay (`dialog` + `kbd`) and in the command palette (`command`). Disabled while typing in inputs (except `Esc`, `⌘/Ctrl+Enter`, `⌘/Ctrl+K`). Users can turn shortcuts off in Settings.

| Keys | Action | Scope |
|---|---|---|
| `⌘K` / `Ctrl K` | Command palette | global |
| `?` | Shortcut help | global |
| `⌘J` / `Ctrl J` | Overview: missed, incoming mail, upcoming meetings | global |
| `g` then `d` | Go to dashboard | global |
| `/` | Search | global |
| `c` | Compose | global |
| `g` then `i` / `c` / `a` / `s` / `h` / `n` / `r` / `,` | Go to Inbox / Calendar / Assistant / Search / History / Connect apps / Requests / Settings | global |
| `j` / `k` | Next / previous item | lists |
| `Enter` / `o` | Open | lists |
| `u` / `Esc` | Back to list / close | thread, dialogs |
| `r` / `a` / `f` | Reply / Reply all / Forward | thread |
| `e` | Archive | inbox, thread |
| `#` | Move to trash (with Undo) | inbox, thread |
| `l` | Label | inbox, thread |
| `Shift u` / `Shift i` | Mark unread / read | inbox, thread |
| `1`–`4` | Filter Urgent / Important / Normal / Low | inbox |
| `⌘Enter` / `Ctrl Enter` | Preview & send | compose |
| `z` | Undo last action | global |
| `w` / `m` | Week / Month view | calendar |
| `t` | Today | calendar |
| `n` | New event | calendar |
| `←` / `→` | Previous / next range | calendar |

## 10. Accessibility

- WCAG 2.2 AA. Visible focus ring on every interactive element. Skip-to-content link.
- Hit targets ≥ 40 × 40 px (≥ 44 on touch).
- Lists use `role="listbox"`/`option` or `grid` patterns with roving tabindex; `aria-live="polite"` for new mail and toast messages.
- Dialogs, sheets and drawers trap focus and restore it on close (shadcn/Radix).
- Never rely on colour alone; priority, status and errors always have text and an icon.
- Form errors linked with `aria-describedby`; password meter announces strength text.
- Automated checks: `@axe-core/playwright` on every route in Phase 9.

## 11. Plain-language copy guide

- Write for a smart 12-year-old. Short sentences. Verbs first: "Connect Gmail", "Send email", "Add Google Meet link".
- Avoid: OAuth, token, sync, webhook, API, scope, tenant, JWT, embed. Use: "connect", "update", "access", "sign in".
- Errors say what happened + what to do: "That code didn't match. Check your email and try again." / "Too many tries. Wait 10 minutes and try again."
- Confirmations name the thing: "Send this email to Sam?" not "Are you sure?"
- Buttons are specific: "Send email", "Create event", "Delete my account" (never "OK", "Submit").
- Numbers and times in the user's locale and time zone ("Thu 6 Nov, 9:00 AM").
- AI copy is honest: "Here's what I'll do — check it before I send."
