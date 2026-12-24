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

## Phase 1 — Extract & Stabilize Voice Capture (Global UX)

**Goal:** Reliable voice input and output available from **every** page in Tony, not just `/calendar`.

### Steps
1. **Extract voice state & logic** out of `app/calendar/page.tsx` into reusable modules:
   - `lib/voice/use-voice-assistant.ts` (capture, TTS, pending state, history, cancel/barge-in)
   - `components/voice-assistant-drawer.tsx` (shared drawer, transcript preview, action cards, quick chips)
   - `components/voice-assistant-provider.tsx` (React context mounted once in the app shell)
2. **Mount globally alongside `components/app-sidebar.tsx`:**
   - Add a sidebar trigger button on desktop and a keyboard shortcut (`Alt+V` or `Cmd/Ctrl+K`).
   - Keep the existing inline assistant dock working seamlessly on `/calendar`.
3. **Upgrade live capture UX:**
   - Enable `interimResults = true` so words appear live while speaking.
   - Display explicit states: `Idle`, `Listening…`, `Thinking…`, `Speaking…`.
   - Add a **TTS mute toggle** (persisted in `localStorage`) and **Stop speaking / Barge-in** button when the mic is tapped mid-reply.
   - Add a language selector defaulting to **`en-IN`** (with `en-US` option) for better recognition of Indian names, cities, and cricket terminology.
4. **Add Gemini audio transcription fallback (`POST /api/assistant/transcribe`):**
   - For browsers without Web Speech (e.g., Firefox) or when the user toggles **High-accuracy mode**, record a short `MediaRecorder` clip and transcribe via Gemini multimodal (`GEMINI_API_KEY`).
   - Validate auth, MIME type, duration/size cap (e.g., 2 MB / 20s).
5. **Persist chat history:**
   - Store recent turns in `sessionStorage` so navigating between `/calendar`, `/sports`, and `/vault` preserves context without losing the conversation.

### Done When
- Voice works identically on `/calendar`, `/sports`, `/vault`, and `/vault/dashboard`.
- Users see partial speech live, can mute TTS, can cancel any turn, and Firefox users can still dictate via Gemini audio fallback.

---

## Phase 2 — Context-Aware Brain (`POST /api/assistant`)

**Goal:** Understand natural human speech, resolve pronouns/ambiguity, and **answer questions** instead of just filling the search box.

### Steps
1. **Create `POST /api/assistant`** (authenticated via Supabase SSR cookies):
   - Flip the pipeline: use **Gemini as the primary planner**, keeping instant client-side checks only for exact trivial commands (`"stop"`, `"cancel"`, `"undo"`).
   - Return structured JSON containing:
     - `spokenText` (1–2 crisp sentences safe for TTS)
     - `displayText` (richer on-screen response)
     - `actions[]` (typed list of one or more actions to run or confirm)
     - `needsConfirmation` + `confirmationPrompt` (for destructive/bulk actions)
     - `followUpQuestion` (optional, when a required slot is genuinely missing)
2. **Inject compact live context into every request:**
   - Current date, weekday, time, and timezone (`Asia/Kolkata`).
   - Recent conversation turns (last 6–10 messages) so *"move it to 6pm"*, *"actually make that Friday"*, and *"add a reminder note to that"* work naturally.
   - Compact summary of upcoming/relevant **calendar events** (ID, title, date, time, tag, status) so Gemini resolves *"my cricket match"* → `"India vs Sri Lanka, 1st T20I"` by meaning.
   - Current **Daily Routine** task names/status and **followed sports teams/leagues**.
   - Current active route (`/calendar`, `/sports`, `/vault`, `/vault/dashboard`).
3. **Add real conversational Q&A (no DB mutation):**
   - *"Summarize my day / week."*
   - *"Am I free tomorrow from 5 to 8 PM?"*
   - *"Do I have any schedule conflicts this weekend?"*
   - *"What quizzes or assignments are coming up this month?"*
4. **Add an Undo stack (`lib/voice/undo-stack.ts`):**
   - Record reversible snapshots for create, reschedule, update, mark-done, routine toggle, and pin actions.
   - Expose an **Undo** button on action cards and recognize *"undo"* / *"undo that"* by voice.
5. **Apply risk-tiered confirmation:**
   - **Low risk (execute immediately + Undo):** create event, reschedule, update notes/tag, mark done, add/toggle routine, pin match/vault item, navigate, filter.
   - **High risk (confirm before executing):** delete event, delete all today, unfollow team, bulk updates/deletes.

### Done When
- Natural phrasing works without tripping brittle keyword regex.
- Follow-up pronouns (*"move it"*, *"delete that one"*) and compound requests (*"Add quiz Friday at 10am and check if it clashes with any match"*) succeed reliably.
- Every low-risk action is reversible with a single tap or *"undo"*.

---

## Phase 3 — Full Cross-App Voice Actions & Interactive Cards

**Goal:** Control every core Tony workflow by voice, paired with crisp one-tap cards in chat.

### Action Coverage Matrix

| Area | New Intents / Tools | Example Commands |
|---|---|---|
| **Calendar** | `create_event` (with category tag, notes, repeat), `update_event`, `reschedule_event`, `set_event_status`, `delete_event`, `filter_calendar`, `jump_to_date`, `find_free_slots`, `check_conflicts` | *"Add Physics quiz Friday 10am"*, *"Mark IICPC registration done"*, *"Filter calendar by sports"*, *"When am I free on Sunday?"* |
| **Daily Routine** | `list_routine`, `add_routine_task`, `toggle_routine_task`, `pause_routine_task`, `remove_routine_task` | *"What's left in my routine?"*, *"Mark DSA practice done"*, *"Add 30 min reading to my routine"* |
| **Sports** | `get_next_match`, `get_live_score`, `list_upcoming_matches`, `add_match_to_calendar`, `pin_live_score`, `follow_sports_entity`, `unfollow_sports_entity` | *"When is Real Madrid's next match?"*, *"What's the live score of India vs Sri Lanka?"*, *"Add India's next T20 to my calendar"*, *"Follow Lakers"* |
| **Vault *(titles only)*** | `list_pinned_vault`, `find_vault_item`, `open_vault_item`, `set_vault_pin` | *"Open my Semester 6 timetable"*, *"Show pinned vault items"*, *"Pin API Keys to calendar"* |
| **Navigation** | `navigate` | *"Go to Sports"*, *"Open Vault Dashboard"*, *"Take me back to today"* |

### Interactive Chat Cards
- Render compact typed cards below `displayText`:
  - **Event card:** title, date/time, tag badge, `Mark Done`, `Reschedule`, `Undo`.
  - **Match card:** teams, IST date/time, venue, live score badge (if live), `Add to Calendar`, `Pin Score`.
  - **Routine list card:** remaining items with one-tap checkoffs.
  - **Vault card:** title + lock/open badge + `Open` / `Pin` button (opens existing unlock modal for locked items).
- Add **page-aware quick prompt chips** (e.g., `/calendar`: *Summarize today*, *Check conflicts*; `/sports`: *Live scores*, *Matches this week*; `/vault/dashboard`: *Pinned items*).

### Done When
- Every primary action in Calendar, Routine, Sports (including live scores & Follow), and Vault (title-level) can be triggered by voice without touching navigation menus.

---

## Phase 4 — Mobile PWA & Polish

**Goal:** Make Tony effortless to use one-handed on a phone.

### Steps
1. **Floating push-to-talk button (mobile/PWA):**
   - Thumb-friendly mic button in the bottom-right corner on mobile viewports, expanding cleanly into a bottom-sheet assistant overlay.
2. **Audio & timing polish:**
   - Optional subtle start/stop chimes (respecting mute state).
   - Graceful error recovery for offline mode, microphone permission denial, and Gemini rate limits (friendly spoken + visual guidance).
   - Handle rapid follow-up cancellation cleanly if the user taps away or types while speaking.
3. **Optional future infrastructure upgrades:**
   - **Plan 4 (Supabase `cached_fixtures` + GitHub Actions cron):** Makes voice queries like *"any matches this weekend across all my teams?"* instantaneous and protects free RapidAPI quotas.
   - **Optional paid upgrades (only if ever needed):** Dedicated Whisper STT or neural TTS (e.g., ElevenLabs) — not required for the \$0 roadmap.

### Done When
- Opening Tony as a PWA on mobile lets you speak, see live words, get a crisp 1–2 sentence answer + action card, and undo mistakes in under 2 seconds.

---

## Recommended Implementation Order

1. **Phase 1** (Global hook/drawer, interim transcripts, mute/barge-in, `en-IN`, Gemini audio fallback, `sessionStorage` history)
2. **Phase 2** (`POST /api/assistant` with live context, `spokenText`/`displayText`, Q&A, Undo stack, risk-tiered confirmation)
3. **Phase 3** (Routine, Sports, Vault title-only, Calendar status/tags/filters, Navigation, interactive cards)
4. **Phase 4** (Mobile PWA push-to-talk sheet, chimes, offline/quota polish)
