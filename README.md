# 🎙️ My Personal AI Dashboard (Tony)

I built Tony to solve my own daily organization and productivity needs—a single, unified personal dashboard combining a voice-first AI assistant, calendar, daily routines, an encrypted multi-format Vault, and live sports tracking in a cohesive warm-cream interface (`#E4DDD3` / `#f7f2ea` frosted glass with `#00A19B` mint accents).

---

## ✨ Key Features

### 🧠 Global Voice-First AI Assistant (Phases 0–4)
Accessible from every page via the sidebar (`Alt+V` / `Ctrl+K` / `Cmd+K`) or the mobile push-to-talk floating button:
- **Context-Aware Brain (`POST /api/assistant`)**: Uses Google Gemini with live IST date/time context, recent conversation turns, calendar events, daily routines, and followed sports—while never sending decrypted Vault contents to AI.
- **Dual Speech Capture**: Live interim transcripts via Web Speech API (`en-IN` default, `en-US` option) with a `MediaRecorder` + Gemini multimodal audio transcription fallback (`POST /api/assistant/transcribe`, 2 MB cap) and Fast/HD mode toggle.
- **Full Voice UX**: Explicit `Ready` / `Listening` / `Thinking` / `Speaking` states, persisted TTS mute toggle, barge-in / stop speaking, subtle Web Audio start/stop/error chimes (gated by mute), offline detection, and actionable mic/quota error guidance.
- **Safe Cross-App Actions & Undo**: Create/update/reschedule/delete/tag/filter Calendar events, check/manage Routine tasks, follow/pin Sports matches and control floating score windows, open/pin Vault items by title only, interactive result cards, risk-tiered Confirm/Cancel prompts, and an Undo stack.
- **Session History & Mobile Sheet**: User-scoped `sessionStorage` chat history (last 50 turns), page-aware quick prompt chips, and safe-area bottom-sheet styling on mobile.

### 📅 Interactive Calendar, Recurring Events & Image Schedule Scanner
- **Permanent Left Sidebar Layout**: Consistent navigation across Calendar, Routine, Upload Schedule, Vault, and Sports while keeping Tony's warm cream glass theme and typography.
- **Upload Schedule from Image**: Upload, drag-and-drop, or paste timetable/flyer screenshots; Gemini Vision extracts events, dates, and times into an editable confirmation list with duplicate detection before saving.
- **Recurring Events Engine**: Supports *Daily*, *Weekly*, *Monthly*, *Annually*, and *Custom* intervals (e.g., *"Every 2 days once"*) with recurrence badges and breakdowns.
- **Sports & Category Filtering**: Filter by *Quiz*, *Assignment*, *Sports*, and *Other*; drag-and-drop rescheduling; dedicated Today's Schedule card; and a **Pinned Vault** section right on the calendar page.

### 📝 Cloud-Synced Daily Routine Tracker
- **Daily Habits & Time Pickers**: Checklist independent of calendar dates with optional scheduled times.
- **Supabase Sync & Auto-Reset**: Backed by PostgreSQL with Row Level Security (RLS), synced across mobile and desktop, automatically resetting completed items each new day.

### 🛡️ Encrypted Vault v4 — Rich Multi-Format Lockers (Phases 7–8)
All Vault contents remain **100% client-side AES encrypted** (`crypto-js`) inside a versioned JSON payload (`version: 4`, backward-compatible with plain text and v2/v3 payloads)—zero plaintext leaves the browser or leaks onto locked cards:
- **Core Formats**: *Note*, *Receipt*, *Media*, *Document*, and *Timeline* (chronological milestones, Common Data, and Calendar event import).
- **Checklist Lockers**: Inline task toggling, due dates, group tags, `@dnd-kit` drag-to-reorder, progress bar (`X / Y done`), *Hide completed*, and *Reset all*.
- **Links / Bookmarks Lockers**: Validated `http:` / `https:` URLs only, optional notes & groups, group filter pills, safe **Open** (`rel="noopener noreferrer"`), and **Copy URL** feedback.
- **Structured Table / Ledger Lockers**: Add/rename/delete/reorder columns with typed cell editors (`text`, `number`, `date`, `status` pills, `url`), numeric-aware column sorting, toggleable `Σ` Sum/Total footer, mobile horizontal scroll, and RFC 4180 CSV export.
- **Multi-Block (Smart Combo) Lockers**: Compose any mix of `note`, `checklist`, `table`, `links`, and `attachments` blocks inside one encrypted locker with `@dnd-kit` drag-to-reorder, inline block renaming, collapse/expand, delete confirmations, and a one-click non-destructive **"Convert to Multi-Block"** button on existing lockers.
- **Calendar Pinning & Global Viewer**: Pin lockers to `/calendar` (synced via `is_pinned`) and unlock, view, or interactively edit structured lockers directly inside the modal without leaving the page.
- **Backup, Restore & Optional Per-Item Passwords**: Master password gate, optional locker-level passwords, drag-and-drop ordering, and local backup/restore.

### 🏆 Sports Fixture Tracker & Draggable Multi-Window Live Scores (Phases 5–6)
- **Follow Any Team, Player, or League**: Zero-cost discovery via ESPN / TheSportsDB / Jolpica / optional Cricbuzz search plus an SSRF-safe `.ics` calendar feed importer (`POST /api/sports/ics-preview`, `POST /api/sports/follow`).
- **Dynamic Sport Filters**: Live schedules and fixture counts grouped by sport (Cricket, Football, F1, Kabaddi, and more) with user-owned unfollow support.
- **Draggable Multi-Window Pinned Matches**:
  - Pin up to **5** simultaneous floating live score windows in Tony's warm cream theme.
  - Pointer Events dragging with viewport resize clamping, bring-to-front stacking, cascading offsets, `Arrange`, `Minimize all`, and `pill` / `card` / `detailed` view modes.
  - **Visual score-change flash** (`#00A19B`, `prefers-reduced-motion` aware) with **no audio alerts**.
  - Visibility-aware polling (`35s` live / `90s` scheduled), `"Updated Xs ago"`, kickoff countdown, ghost mode toggle, and one-tap `+ Calendar`.
  - **Rich Match Details (`?details=1`)**: `Overview`, `Timeline / Scorecard` (football ESPN summary/lineups/stats, cricket both innings + toss/run rate, NBA/NFL/MLB/NHL/MMA/Tennis), and `Stats` tabs.
  - **Voice Control**: Ask Tony to expand, minimize, arrange, or unpin floating match windows (`control_pinned_window`).

---

## 🛠️ Tech Stack

- **Framework**: Next.js 16 (App Router, Webpack, TypeScript), React 19
- **Styling**: Tailwind CSS v4 & Vanilla CSS (warm cream glassmorphism theme)
- **State & Drag-and-Drop**: Zustand, `@dnd-kit/core` + `@dnd-kit/sortable`, `@fullcalendar/*`
- **Database & Auth**: Supabase (PostgreSQL, Row Level Security, SSR Auth)
- **AI & Speech**: Google Gemini API, Web Speech API, `MediaRecorder`, Web Audio API cues, `chrono-node`
- **Security**: Client-side AES encryption (`crypto-js`), URL scheme sanitization, SSRF-guarded `.ics` fetching
- **PWA**: `@ducanh2912/next-pwa` with service worker caching and mobile safe-area UX

---

## 📦 Getting Started

### 1. Clone & Install
```bash
git clone https://github.com/PranavHariharan19/Voice-Assistant.git
cd Voice-Assistant
npm install
```

### 2. Environment Variables
Create `.env.local` in the project root:
```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
GEMINI_API_KEY=your_gemini_api_key
# Optional: enables live/search cricket enrichment via RapidAPI Cricbuzz
RAPIDAPI_KEY=your_rapidapi_key
```

### 3. Database Migrations
Apply the SQL migrations in [`supabase/migrations/`](./supabase/migrations/) to your Supabase project (in chronological order):
- `20261023_fix_favorite_entities_rls.sql`
- `20261119_create_routine_tasks.sql`
- `20261123_add_status_to_events.sql`
- `20261207_add_position_to_vault_items.sql`
- `20261215_add_is_active_to_routine_tasks.sql`
- `20261220_add_is_pinned_to_vault_items.sql`
- `20261223_allow_user_entity_sources_writes.sql`

> **Note:** Vault v4 rich locker formats (`checklist`, `links`, `table`, `multi`) require **zero** database migrations—everything is stored inside the client-side encrypted JSON payload.

### 4. Run Locally
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) to view the app.

### 5. Build for Production
```bash
npm run build
npm run start
```

---

See [`roadmap.md`](./roadmap.md) for the full phase-by-phase engineering history and completed milestones (Phases 0–8).

*Built with passion as a personal tool to make daily routine, calendar management, sports tracking, and private vault storage effortless.*
