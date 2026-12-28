# Design System

> Status: Revision 3 (2026-12-07). Reference images received: **A** "Your AI key" screen and **B** dashboard layout (§5.1). Layouts follow them closely; anything unclear → ask. The Home (landing) page has no reference image yet.

## 1. Principles

1. **What matters most is biggest.** Urgent mail and today's meetings get the most visual weight; everything else recedes.
2. **Warm and focused.** Cream/espresso surfaces, burnt orange only where action matters (≈10–15%), steel blue for small touches. State never relies on colour alone.
3. **Plain language.** "Connect Gmail", not "Authorize OAuth scope".
4. **Nothing irreversible without a preview.** Every send shows a preview; every destructive action has Undo.
5. **Instant feedback.** Every click reacts within 100 ms (optimistic UI, pressed states, skeletons). No blocking spinners.
6. **Keyboard optional, never required.**

## 2. Colour tokens (palette v2: neutral greys, orange, violet; per reference B)

Palette v2 (2026-12-08, your request: "change the colour as per the reference image, for both dark and light mode") replaces the poster palette (cream / smoke brown / steel blue). Neutral grey page, white cards, one orange accent, violet as the second data colour. Data in `apps/web/lib/theme/tokens.ts`; CSS in `apps/web/app/globals.css` as raw `--od-*` tokens on `:root` (light) and `.dark` (dark, set by `next-themes` with `attribute="class"`; system default), then mapped onto the shadcn variables so every component picks them up. `lib/theme/contrast.test.ts` checks that both files agree and that every pair is readable (35 pairs per theme). Theme choice: Light / Dark / System (account menu and landing navbar).

These tables are the source of truth for tokens, kept as data so a future mobile theme can mirror them (ARCHITECTURE §17). No hard-coded colours in TSX (a test enforces it). One exception: brand logos from SVGL (`components/ui/svgs/`) keep their makers' own colours, as brands require; GitHub's mark switches between its light and dark versions with the theme.

### 2.1 Raw palette

| Role | Light | Dark | Use |
|---|---|---|---|
| `--od-bg` page | `#F6F6F5` | `#0E0E10` | page background |
| `--od-surface` cards, popovers, top bar | `#FFFFFF` | `#18181B` | surfaces |
| `--od-sidebar` | `#F6F6F5` (same as page, like the reference) | `#131316` | sidebar |
| `--od-text` | `#18181B` | `#F4F4F5` | body text |
| `--od-muted` | `#6B6B72` | `#A1A1AA` | secondary text |
| `--od-primary` brand orange | `#F26B1D` | `#FB7A3C` | brand mark, chart series 1, large accents only in light mode |
| `--od-primary-strong` accessible orange | `#C2410C` | `#FB8A4A` | buttons, orange text, icons at normal size |
| `--od-secondary` / `--od-secondary-text` | `#F1F1EF` / `#52525B` | `#202024` / `#D4D4D8` | quiet buttons, toggles |
| `--od-highlight` violet | `#6D28D9` | `#A78BFA` | focus ring, "Important", assistant series, AI chips |
| `--od-success` green | `#15803D` | `#4ADE80` | "up" change lines only (always with an arrow and sign) |
| destructive red | `#C81E1E` | `#F87171` | Delete / Disconnect / Remove and "down" change lines |
| muted fill / sidebar hover | `#F1F1EF` / `#EEEEEC` | `#202024` / `#26262A` | hover, selected nav, toggles |
| border / input border | `#E8E8E6` / `#88888F` | `#2A2A2E` / `#6B6B74` | dividers / field borders (WCAG 1.4.11) |
| chart 1–5 | `#F26B1D`, `#7C3AED`, `#22C55E`, `#EAB308`, `#E4E4E7` | `#FB7A3C`, `#A78BFA`, `#4ADE80`, `#FACC15`, `#34343A` | data; chart-5 = empty / future dots |

### 2.2 Contrast (WCAG 2.2, measured; full list in `contrast.test.ts`)

| Pair | Light | Dark |
|---|---|---|
| text / bg, surface | 16.38 / 17.72 ✓ | 17.54 / 16.12 ✓ |
| muted / bg, surface | 4.89 / 5.29 ✓ | 7.52 / 6.91 ✓ |
| muted on muted fill / sidebar hover | 4.68 / 4.55 ✓ | 6.33 / 5.88 ✓ |
| brand orange `--od-primary` as text / surface | 3.05 ✗ (graphics and ≥ 24 px bold only) | 6.71 ✓ |
| `--od-primary-strong` as text / surface, bg | 5.18 / 4.79 ✓ | 7.45 / 8.11 ✓ |
| button label on primary fill | `#FFFFFF` on `#C2410C`: 5.18 ✓ | `#1A0B03` on `#FB7A3C`: 7.27 ✓ |
| violet highlight / surface | 7.10 ✓ | 6.51 ✓ |
| success green / surface | 5.02 ✓ | 10.17 ✓ |
| destructive / surface; label on destructive fill | 5.74; 5.74 ✓ | 6.40; 6.98 ✓ |
| icon on orange chip / violet chip (≥ 3) | 4.54 / 5.82 ✓ | 6.25 / 5.42 ✓ |
| input border / surface, bg (≥ 3) | 3.52 / 3.26 ✓ | 3.36 / 3.66 ✓ |
| chart dots 1 / 2 on surface (≥ 3) | 3.05 / 5.70 ✓ | 6.71 / 6.51 ✓ |

Rule: in light mode, orange at normal text size or on a button always uses `--primary-strong`; the brand orange `#F26B1D` is for the logo tile, chart dots and large display accents.

### 2.3 Mapping onto shadcn tokens

| shadcn variable | Light | Dark |
|---|---|---|
| `--background` / `--foreground` | bg / text | bg / text |
| `--card`, `--popover` (+ `-foreground`) | surface / text | surface / text |
| `--primary` / `--primary-foreground` | `#C2410C` / `#FFFFFF` | `#FB7A3C` / `#1A0B03` |
| `--secondary` / `--secondary-foreground` | `#F1F1EF` / text | `#202024` / text |
| `--accent` (hover fills) | text at 6% over surface | text at 10% over surface |
| `--muted` / `--muted-foreground` | `#F1F1EF` / `#6B6B72` | `#202024` / `#A1A1AA` |
| `--border` / `--input` | `#E8E8E6` / `#88888F` | `#2A2A2E` / `#6B6B74` |
| `--ring` | violet `#6D28D9` | `#A78BFA` |
| `--destructive` / `--destructive-foreground` | `#C81E1E` / `#FFFFFF` | `#F87171` / `#1F0606` |
| `--highlight`, `--success` (Tailwind `text-highlight`, `text-success`, `border-highlight`) | `#6D28D9`, `#15803D` | `#A78BFA`, `#4ADE80` |
| `--chip-primary`, `--chip-highlight` (KPI icon chips: `bg-chip-primary text-primary-strong`, `bg-chip-highlight text-highlight`) | orange / violet at 12% over surface | same, over the dark surface |
| `--primary-strong` / `--brand` / `--secondary-text` | `#C2410C` / `#F26B1D` / `#52525B` | `#FB8A4A` / `#FB7A3C` / `#D4D4D8` |
| `--scrim` | `rgb(24 24 27 / 0.4)` | `rgb(0 0 0 / 0.6)` |
| `--chart-1…5` | see 2.1 | see 2.1 |
| `--sidebar` / `--sidebar-accent` | `#F6F6F5` / `#EEEEEC` | `#131316` / `#26262A` |

Radius `0.75rem` (cards `rounded-xl`), thin borders, a very soft shadow on cards; no outline frame (the v1 orange frame is gone).

### 2.4 Priority badges

| Level | Treatment |
|---|---|
| Urgent | Solid primary pill, `WarningCircle` icon, label "Urgent" |
| Important | Violet outlined pill (`border-highlight text-highlight`), `Star` icon, label "Important" |
| Normal | Muted text "Normal" |
| Low | Muted text "Low" |

Colour is never the only signal: every level has its word, and the two pills have icons.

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
- **Dashboard (`/app`, first nav item "Home", landing route after sign-in; layout per reference B, §5.1; built 2026-12-08):** heading `Good morning, Priya` (H1; night period: `Working late, Priya?`), a muted line "Last updated {n} ago · {weekday, date at time}" in the user's zone, and today's quote (italic, attributed). **KPI row** (4 cards, 2×2 on tablets, stacked on phones): Unread mail ("{n} urgent"), Meetings today, Missed while away ("Since {time}"), AI actions this week (change vs last week). Each card: tinted icon chip, title, corner arrow link, big number (or "—" read as "Not available", with "Connect Gmail to see it"), a footer line and a dot sparkline (faded dots when there is no data). **Your activity** card (2/3 width on wide screens): actions in the last 7 days + change vs the 7 before, pill "Assistant did {n}%", Week / Month toggle, legend (You = orange, Assistant = violet), dot-matrix chart (one column per day, each dot = 1 or more actions, "Today" divider, later days faded), a visually hidden table of the same numbers, and an empty message when there's nothing yet. **Upcoming meetings** beside it (next 24 h; "Join" from 10 min before start). **Incoming mail** table (sortable From / Subject / Priority / Received with `aria-sort`, avatar initials, subject links to the thread) and **Missed since you were away** beside it. Greeting period from `user_settings.timezone`: morning 05:00–11:59, afternoon 12:00–16:59, evening 17:00–21:59, night 22:00–04:59. All values from `dashboard.summary`; skeleton while loading; until Gmail/Calendar are connected, empty states point to Connect.
- **Overview palette (`⌘J` / `Ctrl J`, also a "Quick overview" button on the dashboard):** `command` dialog with groups Missed / Incoming mail / Upcoming meetings, fuzzy search over subject, sender, title, attendee; Enter opens the thread or event.
- **Your AI key (`/app/settings/ai-key`, matches reference A, §5.1):** page title "Your AI key" (700) + one-paragraph explanation; segmented tabs **OpenAI · Google Gemini · Anthropic (Claude)** (active tab = primary-tinted fill); label "API key" + input "Paste your key" + ghost button **Check key**; provider help line ("From console.anthropic.com, API keys. Starts with sk-ant-."); note "Your key is stored encrypted. You pay your provider for what you use."; **Save** (disabled until the key has passed Check); footer recommendation to remove the key when done and disable it at the provider. Saved state shows `•••• last4`, added date, **Remove key**. Pro-only providers show a lock and "Available on Pro" with an Upgrade link. All provider names, help text and prefixes come from `ai.providers` (API), not hard-coded in the component. Explanation copy, adapted from the reference per Q15: "OneDesk comes with a few AI models for suggestions and the chat. To use other models, add your own OpenAI, Gemini or Claude key: OneDesk uses it instead, with no daily chat limit." Footer: "We recommend removing your key here once you are done, and disabling it with your provider too. That is the best practice for any API key: make a new one when you next need it." Error copy: "That key didn't work. Check you copied all of it." The input is cleared after save. **As built (5A):** a status line under the explanation says which AI is in use ("OneDesk is using your OpenAI key (gpt-6-luna).", "…its built-in AI: 12 of 200 chats used today.", or how to get AI); the tab bar stacks on phones; the input is a password field; Check key turns into "Key works" (success colour) for exactly the text that passed, and Save is enabled only then; a saved key shows a card with •••• last4, "Added <date>", the model choice (radio: standard "quick and cheaper" / larger "stronger, costs more") and **Remove key** (destructive) behind a confirmation dialog. Remove has no Undo: the key isn't kept anywhere, so it can't come back; the dialog says it is deleted straight away and to disable it with the provider too. Below the card, "Replace with a new key" uses the same Check → Save form.
- **Billing (`/app/settings/billing`):** plan card (Free/Pro, price and limits from `billing.plans`), usage bars for today/this period, Upgrade (opens Razorpay Checkout), payment history table, Cancel Pro. **As built (Phase 7):** H1 "Plan and billing"; Free and Pro cards side by side (price from `plan_limits`, three check lines, "Your plan" chip, primary border on the current one); Pro shows "Renews on …" and Cancel Pro… (confirm says when it ends) or "Cancelled. Pro stays on until …"; Upgrade opens Checkout in the brand colour; after paying an "Activating Pro…" notice until Razorpay confirms (then "Still waiting for Razorpay" after 2 minutes); "Today, with OneDesk's AI" bars on Pro; Payments table (date, amount, Paid / Failed / Refunded). Without keys: an info alert and Upgrade disabled.
- shadcn `sidebar` (collapsible to icons with a rail and `Ctrl/⌘ B`; `sheet` on mobile), built per reference B: brand tile + "OneDesk" + collapse button; Google account card ("Not connected" until Phase 3, opens Connect apps); nav Home, Inbox, Calendar, Assistant, History, Feature requests (current page has `aria-current`); "Connected apps" group with a + that opens Connect apps; user card at the bottom (initials avatar, name, "Free plan" / "Pro plan", menu with theme, Settings, Log out), then Settings and Log out links. A "Skip to content" link comes first. Planned nav order by importance: **Home**, Inbox, Calendar, Assistant, Search, History, Connect apps, Requests, Settings. Sidebar structure per reference B (§5.1). Unread/urgent counts as text badges.
- Top bar (sticky, built): menu button on phones, Search (opens `/app/search`), **Write** (primary, opens compose). Theme toggle and account menu live in the sidebar user card.
- **Inbox:** two panes ≥ 1024 px (list 400 px + reading pane); single pane with back button on mobile. **As built (Phase 3A):** the title ("Inbox") opens a folder menu (Inbox, Sent, Archive, Trash); a refresh button checks for new mail; a search box hands the words to Search; tabs All · Unread · Urgent · Important · Starred (Normal and Low are left out until the assistant sorts mail, Phase 5, because until then every message is Normal). Rows: unread dot, sender (600 when unread) with the message count, star, attachment icon, time, subject with Urgent/Important pill, snippet. Hover or keyboard focus shows Archive, Mark read/unread, Star, Trash (40 px targets); in Trash, Restore. Empty, not-connected and "Bringing in your mail…" states.
- **Thread:** messages stacked, latest expanded; sticky action bar (Reply, Reply all, Forward, Archive, Label, Trash). **As built (Phase 3A):** Back (phone), Archive / Move to inbox, Mark unread, Star, Labels menu, Trash (Restore in Trash); subject as the page heading with its priority pill; each message shows sender, date, To/Cc and its plain-text body; attachments listed with size. Reply, Reply all and Forward come with Phase 3B.
- **Compose:** a full page (`/app/compose`) on every screen size, and replies or forwards open under the conversation (as built, T3.6); fields To, Cc (hidden behind "Add Cc"), Subject, Body; "Preview & send" → preview → Send → undo toast. **As built (Phase 3B):** Write opens `/app/compose` (a page, full width on phones); Reply, Reply all (shown when the newest message went to more than one person) and Forward open the same form *under the conversation*, so the message being answered stays in view (instead of a drawer / floating panel). To, Cc and Bcc are chips (Enter, comma, Tab or leaving the field makes a chip; Backspace removes the last; pasted lists split; a non-address stays with "“x” isn't an email address."). Attachments show name + size and "x MB of 10 MB". "Saved to drafts" appears 2 s after typing stops. "Preview & send" (or Ctrl/⌘ Enter) shows the whole message, with a note when there's no subject; Send then closes the form and shows "Sending…" with Undo for the person's undo seconds; Undo brings the draft back in the editor; afterwards "Sent." or a plain failure message. Discard (bin icon) asks first. `/app/drafts` lists Gmail drafts (also in the inbox folder menu). The label menu ends with "New label…", which creates the label in Gmail and adds it to the conversation.
- **Calendar:** 7-day grid (default), Month toggle (segmented control), Today button, prev/next. Current time line. Click empty slot → quick-create popover (title, time, guests, "Add Google Meet link" switch, on by default if guests present). Event chips: solid for accepted, outlined for tentative, struck-through for cancelled. **As built (Phase 4A):** header with the range as the page title ("21 – 27 Dec 2026" / "December 2026"), Today, Previous / Next, a Week | Month segmented control (saved in settings) and Check for changes. Week: day headings (today in an orange circle), an all-day row (two per day, then "+N more"), hours at 48 px, overlapping events side by side, events shorter than 25 minutes drawn one line tall, a red line at the current time; opens at 07:00 or the week's first event. Month: six weeks, other months' days greyed, three events a day with their start time, "+N more" opens the day's list, the day number opens that week. Chips: solid tint with an orange edge (going / organiser), dashed outline (not answered or maybe), struck through and grey (declined); screen readers hear "not confirmed" / "you declined". Clicking an event opens a popover: title, date and time, Repeats, place, **Join Google Meet**, your answer, guests with their answers, notes, Open in Google Calendar. Phones (< 768 px): the same days as a list (a week lists every day, "Nothing planned" when empty; a month lists only busy days), with a Meet button per event. Keys: w, m, t, ←, →. **Writing (Phase 4B):** clicking an empty part of a day opens the quick-create popover next to a highlighted half-hour (month: the day): Title, date, start – end, Guests (chips), "Add Google Meet video call" (on with the first guest unless you flipped it), More options, Cancel, Save. The full form is a sheet (right on desktop, bottom on phones; New event button or n): Title, All day, Starts / Ends rows (date + time; From / To for all-day), Guests, Meet, place, notes. With guests the button says "Save and invite" (new) or "Save and update guests" and a line says Google will email them. Errors stay in the form. Event details end with Edit and Delete (organiser) or "Remove from my calendar" (guest); deleting asks first and says whether guests will be emailed. Changes show at once; the toast offers Undo.
- **Assistant:** chat center; preview cards for pending actions with Approve / Edit / Cancel; collapsible **history panel** on the right (`sheet` on mobile) listing recent sessions and AI actions with "View full history". **As built (Phase 5):** H1 "Assistant" with Delete conversation (trash, confirm), New conversation and a show/hide History button (History opens a sheet on phones). Empty conversation: "Ask in plain words" + one line on approvals + four suggestion buttons. Without AI: a card "The assistant needs an AI key" with Add your AI key (and See Pro on Free); the composer is disabled. Messages: yours right-aligned (primary tint), the assistant's left (muted); "Thinking…" with a pulsing sparkle (still with reduced motion) while it works; the log is `role="log"`. Preview cards (violet border while waiting): "Email to send" (To / Cc chips, Reply to, Subject, body) or "Event to add" (Title, When in the event's zone, Guests, Where, "A Google Meet link is added"); status chip Waiting for you / Working… / Done / Cancelled / Didn't go through / Expired; recipients never mailed before are red chips with a warning icon ("new to you" for screen readers) and are named again in the confirmation. Approve… opens "Send this email to …?" / "Add “…” and invite …?" (Go back / Send or Add event); Edit turns the card into a form (email fields; event title, start/end in its zone, guests, place, Meet); Cancel says "Cancelled. Nothing was sent." The composer sticks to the bottom (Enter sends, Shift+Enter new line, a counter near 4,000 characters). No word-by-word streaming yet (T8.3).
- **Priority (Phase 5):** the open conversation has a Priority menu next to its pill (Urgent / Important / Normal / Low, "Not sorted" before the assistant sorts it); choosing one says "Marked as urgent." and the assistant never changes it again.
- **Integrations ("Connect apps", built T2.4):** "Ready to connect" cards (Gmail, Google Calendar: tinted icon chip, name, one-line purpose, status chip with icon + words, "Connected as …", plain error line, one main action: Connect / Reconnect / Disconnect / Start again) and a "Coming soon" grid for the other seven. **Phase 6:** all nine are ready to connect; the guide names who shows the Allow page (Google, Slack, GitHub, Atlassian) and Disconnect links to that company's connected-apps page. Connect opens a `sheet` with a stepper (`Step 1 of 3`, progress bar): what OneDesk will do → allow access at Google (Corsair named, password never seen) → come back. Disconnect is an `alert-dialog` that links to Google's connections page. **As built (charts and logos update):** each app shows its own logo in its own colours, from SVGL (`components/integrations/brand-logos.tsx`); SVGL has no Google Docs or Jira logo, so Docs keeps a generic page icon and Jira shows Atlassian's. UI icons stay Iconoir. A banner ("Gmail needs reconnecting…" + Reconnect) shows across the app while an app has lost access; the return page says "Finishing connection…" and continues to where the person started.
- **Apps (Phase 6, D98):** "Apps" in the main nav (after Calendar) opens `/app/apps`, a grid of every app (icon chip, name, one line, status chip, "Open" or "Set up"). Each app page (`/app/apps/drive|sheets|docs|meet|slack|github|jira`) has "All apps", the app's name as H1 with its icon chip and one line; until the app is connected it shows what OneDesk will do, the status and Connect / Reconnect (the same guide, coming back to this page). Drive: search + file list (kind icon, name opens Drive in a new tab, owner, changed) + "Show more files". Sheets: spreadsheet list (search) beside the chosen file: tab pills, the tab as a table (first row as headings), "Add a row" with one field per column → confirm dialog listing the values. Docs: list (search) beside a reader (title, word count, Open in Google Docs, text); "New document" sheet (title, text) → confirm. Meet: "Make a meeting link" → the link + Copy link; recent meetings. Slack: channel list (# or lock, "not joined") beside the channel's messages (newest at the bottom) and a composer ("Post…" → "Post in #general?" showing the message). GitHub: Issues / Pull requests pills, list (title opens GitHub, repo #number); "New issue" sheet (owner/name, title, details) → confirm. Jira: "Assigned to you" rows with a status pill and "Move…" (Jira's own moves) → confirm; "New issue" sheet (project, type, summary, description) → confirm. Every list has loading, empty and "Try again" states. The assistant's app cards show the action's own title ("Message to post in Slack"), label/value lines and the full text, with Approve… and Cancel (no Edit).
- **History:** activity chart at top (EvilCharts bar/area), filters (type multi-select, date range), list with expandable detail and Undo. **As built (Phase 7):** Activity card (stacked bars per day by kind in chart tokens, 7 / 30 / 90 days, "You did n · the assistant did m", legend, hidden table); kind chips (Mail, Calendar, Assistant, Apps, Account; pressed = filled), Done by (Anyone / You / The assistant), From / To dates, Clear filters; entries grouped under day headings: kind icon, summary, time, Assistant chip, Details (label/value lines and "Open in the assistant"), Undo (confirm names the side effect, e.g. guests told) and an Undone chip with the summary struck through; Show more.
- **Requests:** form at top (title, details, type), list below sorted by votes with status chips. **As built (Phase 7):** "Suggest something" card (Title, Kind: New feature / Improvement / Problem, Details); the new request appears at once; Most votes / Newest switch; each card has a vote button (arrow + count, filled when yours, one vote per person), title, status chip (Open, Planned, In progress, Done, Not planned), kind, details, "You" / "Priya S." / "Former user" and date; admins get a status menu per card.
- **Settings:** sections: Appearance, Calendar, Email (undo-send), Assistant & keys, Shortcuts, Account (sessions, sign out, delete). **As built (Phase 7):** each section a card; changes save on click with a toast and can be undone from History. Appearance: Light / Dark / Match my device (radio buttons; the theme then follows you to other devices). Calendar: open in Week / Month, weeks start Monday / Sunday / Saturday. Time zone: "Set automatically" switch (this device's zone) and a list of every zone, enabled when automatic is off. Email: time to undo a send (Send at once, 5–30 seconds). Assistant and plan: links to Your AI key and Plan and billing. Keyboard shortcuts: on/off switch and See all shortcuts. Account: signed in as, server status, devices, and Delete account… (type "Delete my account"; signs out).
- **Shortcuts (Phase 7, D103):** `?` opens a dialog of every shortcut by scope with `kbd` keys; ⌘K opens the command palette (Do: Write an email, Ask the assistant, Quick overview, Keyboard shortcuts; Go to: every page; Theme); ⌘J (or the Overview button in the top bar) opens the overview: a search box and groups Missed while you were away / Incoming mail / Upcoming meetings / Missed meetings, searched on the server as you type; Enter opens the conversation or that week in the calendar. Built so far (T1.22): "Where you're signed in" under the account details: one row per device (laptop/phone icon, "Chrome on Windows", "This device" chip, place · last active), Sign out per row and "Sign out all other devices" (shown with 2+ others), each behind a confirm dialog (can't be undone, so no Undo toast); this device signs out through Clerk.

### Public pages
- Navbar: logo, How it works, Sign in, **Get started** (primary), theme toggle. Sticky, blurred background.
- Home: hero (display headline ≤ 8 words, one sub-line, CTA) + looping product demo animation; then 3–4 scroll-revealed sections each = one screenshot + one short line; final CTA.
- How it works: animated 5-step flow, animated data-flow diagram, 3 EvilCharts with an "Illustrative demo data" caption on each, screenshots.
- **As built (Phase 9, D112):** header: brand mark + OneDesk, How it works, theme (from md), Sign in (ghost), Get started (primary); a Skip to content link appears on the first Tab. **Home:** hero "All your work, *one calm desk.*" (accent words `text-primary`, `dark:text-brand`, for contrast), one lead line, Get started free / See how it works, three facts (Undo for every change, Your AI key stays encrypted, Works with your Google account); demo frame on the right (stacked on phones): the request is typed, the preview cards appear ("Do both" / "Edit"), then the inbox sorts itself by importance; caption "n of 3 · …", Pause/Play, Previous, Next. Then four alternating sections on a muted band (Inbox, Calendar, Assistant, Apps), each a heading, one line and a product preview; closing card "Clear your desk in five minutes". **How it works:** title + lead, five numbered steps with a brand-coloured line that fills as you scroll, each with a preview; "Where your data goes" (SVG: You → OneDesk → Your data / Google / AI provider, flowing dashed links, the same facts as a list under it); "What a month can look like": three chart cards (Hours in email per week, Your inbox by importance, Assistant suggestions), each captioned *Illustrative demo data*, dashed lines for the second series; closing card. **Product previews** (`product-frame.tsx`) are drawn with the same tokens and made-up names, `aria-hidden`; the "Important" chip is solid `bg-primary`. Footer: mark, tagline, links, theme on phones.

### 5.1 Reference images (follow closely)

**A. "Your AI key"** (`api_key_tab.png`) → `/app/settings/ai-key`. Dark theme; warm espresso-to-black gradient with a faint honeycomb pattern top-right (decorative, `aria-hidden`, honours reduced motion and contrast). Title "Your AI key" (700, H1); one muted paragraph; a **segmented tab bar** in a rounded bordered container (OpenAI · Google Gemini · Anthropic (Claude)): active tab = dark burnt-orange (primary-tinted) fill with light text, inactive = muted text; label "API key" (500); wide rounded input "Paste your key" with a ghost **Check key** button to its right; provider help line under the input (from `ai.providers`, e.g. "From console.anthropic.com, API keys. Starts with sk-ant-."); spacer; "Your key is stored encrypted. You pay your provider for what you use."; **Save** (disabled, grey, until Check passes); small muted footer recommendation. Saved state: `•••• last4`, date added, **Remove key** (destructive red, confirm, Undo-safe). Pro-only providers for free users: lock icon + "Available on Pro" + Upgrade link.

**B. Dashboard layout** (`dashboard_image_ref.jpg`; a third-party mock-up used only as a **layout and style** reference — never copy its brand, name, logo or data). Light theme with white cards on a soft grey background, generous whitespace, soft rounded corners, subtle borders, one orange accent. Its colours became palette v2 (§2, D67) and the dashboard follows it closely (D68).
- **Sidebar (left):** logo + "OneDesk" top-left with a collapse button; a selector card with a chevron (OneDesk: connected Google account switcher); nav items with icons, some with count badges and expand chevrons; grouped sections with small muted headings and a "+" button (OneDesk: a "Connected apps" group listing connected integrations, "+" opens `/app/integrations`); a **user card pinned to the bottom** (avatar, name, plan badge such as "Pro plan", chevron menu); then **Settings** and **Log out** links.
- **Main area:** large heading with the time-of-day greeting ("Good morning, {firstName}", §5) and a muted "Last updated 30 sec ago" subline. A **row of KPI cards**: small tinted icon chip + title, large number (700–800), change indicator (arrow icon + sign + text, e.g. "▲ +4.02% vs last week" — never colour alone: green up / red down, always with the arrow and the sign), a compact **dot-matrix bar sparkline** on the right, a small corner arrow link to the related page. OneDesk KPIs: Unread / Urgent, Meetings today, Missed since away, AI actions this week.
- A **large chart card**: headline number + change, a pill badge, a segmented range control (Day / Week / Month), a dot legend, and a **dot-matrix chart** with a vertical "now" divider, faded dots for the projected part and a small annotation pill. OneDesk (built): **Your activity**, actions per day by you and by the assistant from `history_log`, drawn as our own dot-matrix component (`components/charts/dot-matrix-chart.tsx`), Week / Month toggle.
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
| Live updates | No spinners or "refresh" buttons for new data: when mail, events, plan or connected apps change, the page updates in place (Phase 8). Waiting states that depend on someone else ("Activating Pro…", "Bringing in your mail…") change by themselves; after 2 minutes "Activating Pro…" becomes "Still waiting for Razorpay". |
| Assistant reply | "Thinking…" (pulsing Sparks, still under reduced motion) until the first words arrive, then the reply grows in its own assistant bubble (screen readers hear "(still writing)" once); the finished message replaces it. Tool steps show nothing. |
| Search | `/app/search`: one large search box (Enter searches; the words live in `?q=`), a segmented All / Mail / Events control, then a filter card (From, From date, To date, Label, Has attachment, Unread, Clear filters). Results in one card list: mail (subject bold when unread, sender, two-line snippet, time) and events (title, day and time or "all day", place), each with small outline badges saying what found it: Words, Meaning, Gmail. Notes ("Searching by meaning needs…") sit above the list with an info icon. Empty: "Type something to search for, or pick a filter." / "Nothing found." |
| Onboarding | Checklist card (dashboard and Inbox) until complete, reflecting real progress: Connect Gmail → Connect Calendar → See your priority inbox / try a priority filter → Ask the assistant → Learn shortcuts. Dismissible. |

## 7. Motion (`motion` package)

- Durations: micro 120 ms, small 180 ms, panel 240 ms, page 280 ms. Easing `cubic-bezier(0.2, 0, 0, 1)`.
- Micro-interactions: button press scale 0.98, list row archive = slide + collapse, toast enter/exit, sidebar collapse, preview card reveal.
- Landing: hero demo loop (fake cursor composes a sentence → preview cards appear → inbox re-sorts by priority), scroll reveals (`whileInView`, once), step-flow progress line.
- `prefers-reduced-motion: reduce` → `MotionConfig reducedMotion="user"`: fades only, no movement/looping; demo loop shows static frames with Next/Prev buttons.

## 8. Charts (EvilCharts on Recharts 3)

- Series colours come only from `--chart-1…5` (orange, violet, green, yellow, empty grey) so charts match both themes.
- Dot-matrix charts (dashboard): `components/charts/dot-sparkline.tsx` (KPI cards, decorative, `aria-hidden`) and `dot-matrix-chart.tsx` (HTML dots so they stay round at any width; text alternative = hidden table + caption "Each dot is …").

- Installed from the EvilCharts shadcn registry (`recharts-*` items only, not ECharts) into `components/evilcharts/`.
- Series also stay distinguishable without colour via: **line style** (solid / dashed / dotted), **area pattern** (solid, hatched, dotted, lines variants EvilCharts provides), **direct labels** at line ends, and legend shapes.
- Max 4 series per chart. Tooltips show value + series name in text.
- Every chart has a text alternative (`aria-label` summary + a visually hidden table).
- How it works charts carry the caption **"Illustrative demo data"**.
- **States:** loading uses EvilCharts' own skeleton (`isLoading`); empty and error use `components/charts/chart-states.tsx` at the chart's height; every chart sits in a `ChartBoundary`, so one that fails to draw shows "Try again" instead of breaking the page. The How it works charts load on demand, and a failed download offers "Try again".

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
