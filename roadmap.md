# Tony Voice-First Assistant Roadmap

A practical, **\$0-cost** step-by-step plan to evolve Tony from a single-page calendar voice shortcut into a true **voice-first assistant** across Calendar, Daily Routine, Sports, and Vault.

---

## Design & Architecture Principles

- **\$0 stack first:** Browser Web Speech API + existing Gemini free tier (`lib/gemini-client.ts`) + existing Supabase, ESPN, TheSportsDB, Jolpica, Cricbuzz, and `.ics` routes.
- **Privacy by default (Vault rule):** Never send decrypted Vault contents to Gemini and never speak locked Vault contents aloud. Voice interacts with Vault **titles and pin/open actions only**.
- **Consistent UI theme:** Preserve Tony's warm latte palette (`#E4DDD3`, `#f7f2ea`, `#00A19B`, `#17211f`, `#D56B68`) and existing typography across every new drawer and card.
- **Fast + trustworthy:** Instant `Undo` for low-risk edits; spoken + visual confirmation for destructive actions.

---

## Target Architecture

```mermaid
flowchart LR
    U["User (Voice or Text)"] --> M["Global Assistant UI\n(AppSidebar + Mobile FAB)"]
    M --> STT["Web Speech API (en-IN/en-US)\n+ Gemini Audio Fallback"]
    STT --> API["POST /api/assistant\n(Auth + Live Context + Gemini)"]
    API --> CTX["Context Snapshot\n(Date/TZ, Chat History,\nEvents, Routine, Sports Titles)"]
    API --> OUT["Structured Plan\n(spokenText + displayText +\nActions + Risk Tier)"]
    OUT --> EXEC["Action Executor\n(Calendar, Routine, Sports,\nVault Open/Pin, Navigation)"]
    EXEC --> UNDO["Undo Stack\n(Button + 'undo')"]
    OUT --> TTS["SpeechSynthesis\n(Mute + Barge-in)"]
    OUT --> CARDS["Interactive Chat Cards"]
```

---

## Phase 0 — Bug Fixes & Baseline *(Completed)*

- [x] Secure `POST /api/intent` with Supabase auth (`401`), transcript validation, and 1,000-character cap (`f2fa1dc`).
- [x] Pass current `Asia/Kolkata` date, weekday, and time to Gemini in `app/api/intent/route.ts`.
- [x] Fix duplicate-event disambiguation infinite loop and unparseable date fallthrough in `app/calendar/page.tsx`.
- [x] Preserve existing `event_time` / `event_date` during partial `reschedule_event` updates.
- [x] Make `deleteEvent` return `Promise<boolean>`, `await` confirmation deletes, and harden affirmative/negation/cancel matching.
- [x] Fix `SpeechRecognition` stale closures, unmount cleanup, `speechSynthesis` cancellation race, and dead `isClarifyingRef`.
- [x] Remove forced 2-second chat drawer auto-close after `query_events`.

---

## Phase 1 — Extract & Stabilize Voice Capture (Global UX) *(Completed)*

**Goal:** Reliable voice input and output available from **every** page in Tony, not just `/calendar`.

### Steps
- [x] **Extract voice state & logic** out of `app/calendar/page.tsx` into reusable modules (`ef09bc7`):
  - `lib/voice/use-voice-assistant.ts` (capture, TTS, history, cancel/barge-in)
  - `components/voice-assistant-drawer.tsx` (shared native `<dialog>` drawer, live transcript preview, controls)
  - `components/voice-assistant-provider.tsx` (React context mounted once in the app shell)
- [x] **Mount globally alongside `components/app-sidebar.tsx`** (`b0e8abd`):
  - Added sidebar trigger button and global keyboard shortcut (`Alt+V` or `Cmd/Ctrl+K`).
  - Kept the existing inline assistant dock working seamlessly on `/calendar`.
- [x] **Upgrade live capture UX** (`207a6d6`):
  - Enabled `interimResults = true` so words appear live while speaking (`aria-live="polite"`).
  - Displayed explicit states: `Ready`, `Listening…`, `Thinking…`, `Speaking…`.
  - Added **TTS mute toggle** (persisted in `localStorage`) and **Stop speaking / Barge-in** handling.
  - Added language selector defaulting to **`en-IN`** (with `en-US` option).
- [x] **Add Gemini audio transcription fallback (`POST /api/assistant/transcribe`)** (`5e44438`):
  - Uses `MediaRecorder` + Gemini multimodal (`GEMINI_API_KEY`) when Web Speech is unavailable or **HD** mode is toggled.
  - Validates Supabase auth (`401`), `audio/*` MIME type, and 2 MB / 20s caps.
- [x] **Persist chat history** (`248654c`):
  - Stores the last 50 turns per `user.id` in `sessionStorage` so navigating between `/calendar`, `/sports`, and `/vault` preserves context.

### Done When
- [x] Voice works identically on `/calendar`, `/sports`, `/vault`, and `/vault/dashboard`.
- [x] Users see partial speech live, can mute TTS, can cancel any turn, and Firefox users can still dictate via Gemini audio fallback.

---

## Phase 2 — Context-Aware Brain (`POST /api/assistant`) *(Completed)*

**Goal:** Understand natural human speech, resolve pronouns/ambiguity, and **answer questions** instead of just filling the search box.

### Steps
- [x] **Create `POST /api/assistant`** (authenticated via Supabase SSR cookies) (`9423b0b`, `c049b8b`, `1783406`):
  - Flipped the pipeline: **Gemini is the primary planner**, keeping instant client-side checks only for exact trivial commands (`"stop"`, `"cancel"`, `"undo"`).
  - Returns structured JSON containing `spokenText`, `displayText`, `actions[]`, `needsConfirmation`, `confirmationPrompt`, and `followUpQuestion`.
- [x] **Inject compact live context into every request** (`9423b0b`):
  - Current date, weekday, time, and timezone (`Asia/Kolkata`).
  - Recent conversation turns (last 10 messages) for natural follow-ups and pronoun resolution.
  - Compact summary of upcoming/recent **calendar events** (from `-3` to `+35` days, ID/title/date/time/info/status).
  - Current **Daily Routine** tasks and **followed sports teams/leagues** (no Vault contents sent to Gemini).
  - Current active route (`/calendar`, `/sports`, `/vault`, `/vault/dashboard`).
- [x] **Add real conversational Q&A (no DB mutation)** (`9423b0b`):
  - Answers day/week summaries, free-slot checks, conflict checks, upcoming quizzes/assignments, and remaining routine tasks directly in `displayText` + concise `spokenText`.
- [x] **Add an Undo stack (`lib/voice/undo-stack.ts`)** (`586ded4`, `c049b8b`, `1783406`):
  - Records reversible snapshots for `create_event`, `reschedule_event`, `update_event`, `add_routine_task`, and `toggle_routine_task` *(pin/mark-done Undo will extend this in Phase 3)*.
  - Exposes **Undo** buttons on messages and recognizes `"undo"` / `"undo that"` by voice.
- [x] **Apply risk-tiered confirmation** (`c049b8b`, `1783406`):
  - **Low risk (execute immediately + Undo):** create event, reschedule, update event, add/toggle routine, navigate, filter.
  - **High risk (confirm before executing via voice or Confirm/Cancel buttons):** `delete_event` and `delete_all_events_today`.

### Done When
- [x] Natural phrasing goes straight to the context-aware planner instead of brittle keyword regex.
- [x] Follow-up pronouns (*"move it"*, *"delete that one"*) and compound requests resolve from history + live context.
- [x] Every supported low-risk mutation is reversible with a single tap or *"undo"*.

---

## Phase 3 — Full Cross-App Voice Actions & Interactive Cards *(Completed)*

**Goal:** Control every core Tony workflow by voice, paired with crisp one-tap cards in chat.

### Action Coverage Matrix

| Area | Implemented Intents / Tools | Example Commands |
|---|---|---|
| **Calendar** | `create_event`, `update_event`, `reschedule_event`, `set_event_status`, `delete_event`, `delete_all_events_today`, `query_events`, `filter_calendar`, `jump_to_date`, `read_todays_events` *(free slots & conflict checks handled via Q&A)* | *"Add Physics quiz Friday 10am"*, *"Mark IICPC registration done"*, *"Filter calendar by sports"*, *"When am I free on Sunday?"* |
| **Daily Routine** | `add_routine_task`, `toggle_routine_task`, `pause_routine_task`, `remove_routine_task` *(listing remaining handled via Q&A)* | *"What's left in my routine?"*, *"Mark DSA practice done"*, *"Add 30 min reading to my routine"*, *"Pause gym task"* |
| **Sports** | `get_next_match`, `get_live_score`, `list_upcoming_matches`, `add_match_to_calendar`, `pin_live_score`, `follow_sports_entity`, `unfollow_sports_entity` | *"When is Real Madrid's next match?"*, *"What's the live score of India vs Sri Lanka?"*, *"Add India's next T20 to my calendar"*, *"Follow Lakers"* |
| **Vault *(titles only)*** | `list_pinned_vault`, `find_vault_item`, `open_vault_item`, `set_vault_pin` | *"Open my Semester 6 timetable"*, *"Show pinned vault items"*, *"Pin API Keys to calendar"* |
| **Navigation** | `navigate` | *"Go to Sports"*, *"Open Vault Dashboard"*, *"Take me back to today"* |

### Completed Steps
- [x] Extended assistant action types, risk tiers (`remove_routine_task`, `unfollow_sports_entity`), card types, and Undo records (`restore_vault_pin`, `unpin_live_score`) in `lib/voice/types.ts` and `lib/voice/use-voice-assistant.ts` (`1544bda`).
- [x] Expanded `POST /api/assistant` with **title-only** Vault metadata, followed sports entity IDs, and all Phase 3 actions (`06a5db1`).
- [x] Executed all Phase 3 cross-app actions + one-tap card handlers inside `components/voice-assistant-provider.tsx`, mounting `VaultItemViewerModal` globally for secure local unlock (`45826fd`).
- [x] Built `components/voice-assistant-cards.tsx` and added page-aware quick prompt chips to `components/voice-assistant-drawer.tsx` (`7266b0c`):
  - **Event card:** title, date/time, status badge, `Mark Done` / `Mark Pending` (plus message-level `Undo`).
  - **Match card:** teams, date/time, venue, LIVE/score badge, `Add to Calendar`, `Pin Score`.
  - **Routine card:** compact tasks with one-tap check/uncheck toggles.
  - **Vault card:** title, `Locked`/`Open` badge, `Open` (launches existing unlock modal), `Pin` / `Unpin`.
- [x] Wired `onFilterCalendar`, `onJumpToDate`, and inline `VoiceAssistantCards` in `app/calendar/page.tsx` (`44db441`).

### Done When
- [x] Every primary action in Calendar, Routine, Sports (including live scores & Follow), and Vault (title-level) can be triggered by voice without touching navigation menus.

---

## Phase 4 — Mobile PWA & Polish *(Completed)*

**Goal:** Make Tony effortless to use one-handed on a phone.

### Completed Steps
- [x] **Subtle Web Audio chimes helper** (`ee46899`):
  - Created `lib/voice/audio-cues.ts` with lightweight rising/falling/error sine tones synthesized via `AudioContext` (zero external audio files, strictly respecting mute state).
- [x] **Floating push-to-talk button (mobile/PWA) & bottom sheet** (`81eb83b`):
  - Created `components/mobile-voice-fab.tsx` (hidden on desktop `xl+`, `/`, and when the drawer is open; lifts above `LiveScoreWidget` when matches are pinned).
  - Updated `components/voice-assistant-drawer.tsx` to render as a safe-area-aware mobile bottom sheet with drag handle, keeping the side-drawer layout on `sm:`+.
- [x] **Audio & timing polish + error recovery** (`1d83d59`):
  - Wired start/stop/error chimes (gated by mute state).
  - Added live `isOnline` detection with offline banner + friendly spoken/visual guidance.
  - Added actionable messages for microphone permission denial, missing mic hardware, network failures, and Gemini `429`/quota limits.
  - Cancelled pending follow-up timers and active TTS/listening cleanly when the user starts typing or dismisses the drawer.

### Optional Future Infrastructure Upgrades *(Not Required for \$0 Roadmap)*
- **Plan 4 (Supabase `cached_fixtures` + GitHub Actions cron):** Makes voice queries like *"any matches this weekend across all my teams?"* instantaneous and protects free RapidAPI quotas.
- **Optional paid upgrades (only if ever needed):** Dedicated Whisper STT or neural TTS (e.g., ElevenLabs).

### Done When
- [x] Opening Tony as a PWA on mobile lets you speak from the floating mic, see live words, get a crisp 1–2 sentence answer + action card, and undo mistakes in under 2 seconds.

---

## Phase 5 — Draggable Multi-Window Pinned Matches Core *(Planned)*

**Goal:** Turn pinned matches into **independent, draggable floating windows** styled in **Tony's warm cream theme** (`#f7f2ea` frosted glass, `#17211f` ink, `#00A19B` mint primary, `#D56B68` rose), with up to **5 simultaneous windows** and a **visual score-change flash** — **no audio alerts**.

### Agreed Decisions
- **Theme:** Tony's warm cream glass theme (`#f7f2ea`, `#00A19B`, `#17211f`, `#D56B68`) instead of the current dark `#17211f/95` ticker.
- **Window limit:** Maximum **5** simultaneous pinned match windows.
- **Alerts:** **Visual score-change flash only** (no audio/sound alerts).

### Steps
1. **Store & polling upgrade (`lib/live-score-store.ts`, `components/mobile-voice-fab.tsx`):**
   - [ ] Upgrade each `PinnedMatch` entry with independent `position: { x, y }`, `viewMode` (`"pill" | "card" | "detailed"`), `zIndex`, and `isGhost` (optional translucent toggle).
   - [ ] Raise pinned match cap from `3` → `5` with graceful migration for existing `localStorage` data.
   - [ ] Add cascading default positions so newly pinned matches never stack invisibly on top of each other.
   - [ ] Poll each pinned match independently (`35s` when live, `90s` when scheduled) and pause polling when `document.visibilityState === "hidden"`.
   - [ ] Update `MobileVoiceFab` to lift upward only when a pinned window is resting near the bottom-right corner.
2. **Draggable multi-window UI (`components/pinned-match-window.tsx`, `components/live-score-widget.tsx`):**
   - [ ] Render an independent floating window per pinned match in Tony's `#f7f2ea` glass theme (supporting multiple expanded windows simultaneously).
   - [ ] Implement Pointer Events dragging (`pointerdown` / `pointermove` / `pointerup` with `setPointerCapture` + `touch-action: none`) that persists position on drop and works on desktop + mobile PWA.
   - [ ] Clamp coordinates inside the viewport on window resize so windows can never get lost off-screen.
   - [ ] Bring clicked/dragged window to the front via per-window `zIndex`.
   - [ ] Double-click drag grip (or tap snap icon) to reset a window to its default corner slot.
   - [ ] Add compact **`Arrange`** / **`Minimize all`** controls when 2+ windows are open.
3. **Visual score-change flash:**
   - [ ] Trigger a brief `#00A19B` highlight pulse on the score whenever a goal, wicket, or point updates *(no audio alerts)*.

### Done When
- [ ] Up to 5 pinned match windows can be dragged anywhere on screen, stay persisted across reloads, and remain within viewport bounds on resize.
- [ ] Multiple pinned windows can stay open simultaneously in `pill` or `card` mode using Tony's warm cream theme.
- [ ] Score changes flash visually without playing any sound alerts.
- [ ] Touch dragging on mobile PWA works smoothly without accidental scrolling glitches.

---

## Phase 6 — Rich Match Details, Extras & Voice Control *(Planned)*

**Goal:** Expand any pinned match window into a rich live view across sports, add lightweight UX polish, and control floating windows by voice.

### Steps
1. **Rich live details API (`app/api/sports/live/route.ts`):**
   - [ ] Add opt-in `?details=1` query param so routine polling stays lightweight while expanded `detailed` mode fetches richer data on demand.
   - [ ] **Football (ESPN `/summary`):** league, kickoff time, stadium/city, attendance/referee (when available), key events timeline (goals, cards, subs), team stats (possession, shots, shots on target, corners, fouls), and optional lineups.
   - [ ] **Cricket (Cricbuzz RapidAPI):** support **both innings** (`inngs1` + `inngs2`), toss/status, run rate, required rate, target, and on-demand mini-scorecard (cached `60s` to protect free quota).
   - [ ] **Other ESPN sports (NBA, NFL, MLB, NHL, Tennis, MMA):** extend `/api/sports/live` beyond football/cricket for live scores, game clock/period, and venue.
2. **Detailed window tabs & UX extras (`components/pinned-match-window.tsx`):**
   - [ ] Render tabbed detail layout when expanded to `detailed` mode: **`Overview`** · **`Timeline / Scorecard`** · **`Stats`** (with clean inner scrolling separate from the drag handle).
   - [ ] Add kickoff countdown & `"Updated Xs ago"` freshness indicator with manual refresh spinner.
   - [ ] Add translucent **ghost mode** toggle so users can peek at calendar cells underneath.
   - [ ] Add one-tap **`Add to Calendar`** (reusing `buildSportsTag` with duplicate check).
3. **Voice control integration (`lib/voice/types.ts`, `app/api/assistant/route.ts`, `components/voice-assistant-provider.tsx`):**
   - [ ] Support natural commands such as *"Expand the India match"*, *"Minimize all live scores"*, *"Arrange pinned matches"*, *"Show stats for Real Madrid"*, and *"Unpin Real Madrid"*.

### Done When
- [ ] Expanding any pinned match loads live details cleanly on demand without slowing background polling.
- [ ] Football, cricket (both innings + scorecard when RapidAPI quota allows), and other ESPN sports display accurate `Overview`, `Timeline / Scorecard`, and `Stats` tabs.
- [ ] Voice commands can expand, minimize, inspect, arrange, and unpin match windows directly.

---

## Phase 7 — Vault v4 Schema, Checklist & Links *(Planned)*

**Goal:** Introduce the backward-compatible **v4 encrypted JSON payload** (zero database migrations) and ship **Checklist** and **Bookmarks / Links** lockers end-to-end across Vault Dashboard, pinned viewer modal, and cards.

### Agreed Decisions
- **Storage:** Backward-compatible v4 JSON schema inside the encrypted `vault_items` payload — existing v1/v2/v3 lockers continue opening unchanged.
- **Privacy & Theme:** Keep strict client-side encryption (never send Vault contents to Gemini) and preserve Tony's warm cream theme (`#E4DDD3`, `#f7f2ea`, `#00A19B`, `#17211f`, `#D56B68`).

### Steps
1. **Schema & backward-compatible parser (`lib/vault-types.ts`):**
   - [ ] Extend `VaultCategory` with `"checklist" | "links"` (leaving clean room for `"table" | "multi"` in Phase 8).
   - [ ] Define typed shapes and empty-draft builders for:
     - `ChecklistItem` (`id`, `text`, `checked`, `dueDate?`, `group?`, `createdAt`)
     - `BookmarkEntry` (`id`, `title`, `url`, `note?`, `group?`, `createdAt`)
   - [ ] Update `parseDecryptedContent()` to parse v4 payloads cleanly while keeping full backward compatibility with legacy plain text and v2/v3 JSON (`timelineEntries`, `commonDataEntries`, `attachments`).
   - [ ] Add safe URL validator (allow only `https:` / `http:` links before rendering clickable anchors).
2. **Modular block components (`components/vault-blocks/`):**
   - [ ] **`ChecklistBlock`:** toggle items inline, add/edit/delete, optional due date & group tag, drag-to-reorder (`@dnd-kit`), progress bar (`X / Y done`), *Hide completed*, and *Reset all* controls.
   - [ ] **`LinksBlock`:** grouped bookmark cards with title, validated URL, short note, filter by group, one-tap **Open** (new tab, `rel="noopener noreferrer"`), and **Copy URL** feedback.
3. **Integrate across Vault Dashboard, Pinned Viewer & Cards:**
   - [ ] Update category picker and editor/viewer in `app/vault/dashboard/page.tsx` for `checklist` and `links` (saving straight through existing encryption + `updateVaultItem` / `createVaultItem`).
   - [ ] Update `components/vault-item-viewer-modal.tsx` so pinned Vault lockers opened from `/calendar` or Voice Assistant render and allow interactive editing (e.g., checking off items, opening links) after unlock.
   - [ ] Add compact format badge icons/labels (`Checklist`, `Links`) to `components/vault-sortable-card.tsx` and keep search/filter working cleanly *(titles & metadata only — zero plaintext leaks on locked cards)*.

### Done When
- [ ] Existing `note`, `receipt`, `media`, `document`, and `timeline` lockers still open and save identically with zero migration errors.
- [ ] Users can create, edit, lock/unlock, pin to Calendar, backup/restore, and interact with `checklist` and `links` lockers in both Vault Dashboard and the pinned viewer modal.
- [ ] All checklist/link contents remain strictly encrypted on the client and never leave the browser in plaintext.

---

## Phase 8 — Structured Table & Smart Combo (Multi-Block) Lockers *(Planned)*

**Goal:** Add **Structured Table / Ledger** lockers and **Multi-Block (Smart Combo)** lockers reusing the Phase 7 v4 schema and block components (`ChecklistBlock`, `LinksBlock`, `TableBlock`, plus notes & attachments).

### Steps
1. **Table & Multi-Block types (`lib/vault-types.ts`):**
   - [ ] Extend `VaultCategory` with `"table" | "multi"`.
   - [ ] Define `TableColumn` (`id`, `label`, `type: "text" | "number" | "date" | "status" | "url"`, `showTotal?`), `TableRow` (`id`, `cells: Record<string, string>`), and `VaultBlock` discriminated union (`note | checklist | table | links | attachments`).
   - [ ] Parse `table` and `blocks[]` cleanly inside `parseDecryptedContent()`.
2. **`TableBlock` component (`components/vault-blocks/table-block.tsx`):**
   - [ ] Add/rename/delete/reorder columns, typed inline cell editors (`text`, `number`, `date`, `status` pill, `url`), add/edit/delete rows, and horizontal scrolling on mobile.
   - [ ] Add column sort toggle, optional numeric **Sum / Total** footer, and optional CSV export.
3. **Smart Combo / Multi-Block composer (`components/vault-blocks/multi-block-editor.tsx`):**
   - [ ] Compose any mix of `note`, `checklist`, `table`, `links`, and `attachments` blocks inside a single locker.
   - [ ] Support **Add block** picker, drag-to-reorder blocks, inline block title editing, collapse/expand, and delete block (with confirmation for non-empty blocks).
   - [ ] Add one-click **"Convert to Multi-Block"** helper on existing single-format lockers (non-destructive mapping into `blocks[]`).
4. **Integrate across Vault Dashboard, Pinned Viewer & Cards:**
   - [ ] Wire `table` and `multi` into `app/vault/dashboard/page.tsx`, `components/vault-item-viewer-modal.tsx`, and format badges (`Table`, `Multi`) on `components/vault-sortable-card.tsx`.

### Done When
- [ ] Users can build ledgers/trackers with typed columns, sorting, and totals, and compose mixed-block lockers reusing `checklist`, `table`, `links`, `note`, and `attachments`.
- [ ] Existing single-format lockers can be converted non-destructively to `multi` and remain fully encrypted on the client.

---

## Recommended Implementation Order

1. **Phase 1** *(Completed)* — Global hook/drawer, interim transcripts, mute/barge-in, `en-IN`, Gemini audio fallback, `sessionStorage` history
2. **Phase 2** *(Completed)* — `POST /api/assistant` with live context, `spokenText`/`displayText`, Q&A, Undo stack, risk-tiered confirmation
3. **Phase 3** *(Completed)* — Routine, Sports, Vault title-only, Calendar status/tags/filters, Navigation, interactive cards
4. **Phase 4** *(Completed)* — Mobile PWA push-to-talk sheet, chimes, offline/quota polish
5. **Phase 5** *(Planned)* — Draggable multi-window pinned matches core in Tony's theme (max 5) + visual score-change flash (no audio alerts)
6. **Phase 6** *(Planned)* — Rich live match details (`?details=1`), UX extras, and voice control for floating windows
7. **Phase 7** *(Planned)* — Vault v4 encrypted schema, `checklist`, and `links` lockers end-to-end
8. **Phase 8** *(Planned)* — Structured `table` ledger and `multi` smart-combo locker composer
